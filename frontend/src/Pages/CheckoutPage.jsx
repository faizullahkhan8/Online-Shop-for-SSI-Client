import { checkoutShippingFee } from "../utils/shippingRadius.js";
import { PageLoading } from "../Components/UI/PageLoading";
import { useSavedUser } from "../hooks/useSavedUser.js";
import { useAddressLookup } from "../hooks/useAddressLookup.js";
import { useDialog } from "../hooks/useDialog.js";
import { validPosition, samePosition, savedRecipient, addressFields, hasDeliveryAddressChanged } from "../utils/location.js";
import { FormField, FieldLabel, FieldControl } from "../UI/FormField";
import { useState, useEffect, useRef } from "react";
import { useSelector, useDispatch } from "react-redux";
import { useNavigate, Link } from "react-router-dom";
import { usePlaceOrder } from "../api/hooks/orders.api";
import { useCheckoutPrescription } from "../api/hooks/prescription.api.js";
import CheckoutPrescriptionNotice from "../Components/CheckoutPrescriptionNotice.jsx";
import { useGetSettings } from "../api/hooks/settings.api";
import { useUpdateUser } from "../api/hooks/user.api";
import { consumeCheckoutItems } from "../store/slices/cartSlice";
import { loginSuccess } from "../store/slices/authSlice";
import {
    Truck,
    CreditCard,
    Wallet,
    ShieldCheck,
    CheckCircle2,
    ArrowLeft,
    Loader2,
    User,
    Phone,
    MapPin,
    Building,
    Home,
    Map
} from "lucide-react";
import LocationPicker from "../Components/LocationPicker.jsx";

const requiredDetails = {
    name: "Enter your full name.",
    phone: "Enter a phone number we can reach you on.",
    street: "Enter your street address.",
    city: "Enter your city.",
};
const moneyLabel = amount => `Rs ${Number(amount || 0).toLocaleString("en-PK", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const CheckoutPage = () => {
    const { items: allItems } = useSelector((state) => state.cart);
    const user = useSavedUser();
    const navigate = useNavigate();
    const dispatch = useDispatch();

    // Only process selected items
    const items = allItems.filter((item) => item.selected);
    const totalAmount = items.reduce((sum, item) => sum + item.totalPrice, 0);

    const { placeOrder } = usePlaceOrder();
    const orderLock = useRef(false);
    const [orderStage, setOrderStage] = useState("");
    const [submissionError, setSubmissionError] = useState("");
    const [touched, setTouched] = useState({});
    const [mapOpen, setMapOpen] = useState(false);
    const [locating, setLocating] = useState(false);
    const [locationError, setLocationError] = useState("");
    const [lookupRetry, setLookupRetry] = useState(0);
    const mapRef = useRef(null);
    const dialogRef = useRef(null);
    const isLoading = Boolean(orderStage);
    const prescriptionItems = items.filter(item => /^[0-9a-f]{24}$/i.test(item._id)).map(item => ({
        product: item._id, variantId: item.variantId, quantity: item.quantity,
    }));
    const { status: prescription, upload: uploadPrescription } = useCheckoutPrescription(prescriptionItems, user?._id);
    const prescriptionAllowed = prescription.isSuccess && !prescription.isFetching && !prescription.isPaused
        && ["not_required", "approved"].includes(prescription.data?.status);
    const { data: settingsData, loading: settingsLoading, fetching: settingsFetching, error: settingsError, refetch: retrySettings } = useGetSettings();

    const [formData, setFormData] = useState({
        recipient: savedRecipient(user),
        payment: {
            method: "COD",
            ispaid: false,
        },
        taxAmount: 0,
        shippingMethod: "standard",
    });
    const [settingsLoaded, setSettingsLoaded] = useState(false);
    const appliedSettings = useRef(null);
    const [availablePaymentMethods, setAvailablePaymentMethods] = useState([]);
    const [mapPosition, setMapPosition] = useState(() => validPosition(user?.addresses?.[0]));
    const [baseShippingFee, setBaseShippingFee] = useState(0);
    const [advShippingConfig, setAdvShippingConfig] = useState(null);
    const savedAddress = user?.addresses?.[0];
    const requiresDeliveryPin = formData.shippingMethod !== "pickup" &&
        Boolean(advShippingConfig?.calculationMethod === "distance" || advShippingConfig?.freeDeliveryEnabled);
    const deliveryPin = validPosition(mapPosition);
    const missingDeliveryPin = requiresDeliveryPin && !deliveryPin;
    const settingsUnavailable = Boolean(settingsError || (!settingsLoading && !settingsFetching && !settingsData?.settings));
    const settingsReady = settingsLoaded && !settingsUnavailable;
    const invalidCart = prescriptionItems.length !== items.length;
    const totalQuantity = items.reduce((sum, item) => sum + item.quantity, 0);
    const shippingFee = checkoutShippingFee({
        shippingFee: baseShippingFee, shippingMethod: formData.shippingMethod, advancedShipping: advShippingConfig,
    }, totalAmount, { ...deliveryPin, city: formData.recipient.city });
    const shippingUnavailable = settingsReady && !missingDeliveryPin && shippingFee === null;
    const grandTotal = totalAmount + (Number(formData.taxAmount) || 0) + (shippingFee || 0);
    const fieldErrors = Object.fromEntries(Object.entries(requiredDetails).filter(([field]) =>
        !String(formData.recipient[field] ?? "").trim()));
    const fieldError = field => touched[field] ? fieldErrors[field] : undefined;
    const touchField = field => setTouched(prev => ({ ...prev, [field]: true }));
    const savedStreet = savedAddress?.street || "";
    const usingSavedPin = Boolean(deliveryPin && samePosition(deliveryPin, savedAddress) &&
        !hasDeliveryAddressChanged(savedAddress, { ...formData.recipient, ...deliveryPin }));
    const searchText = formData.recipient.street === savedStreet
        ? [savedStreet, formData.recipient.city, formData.recipient.state, formData.recipient.postalCode, formData.recipient.country].filter(Boolean).join(", ")
        : formData.recipient.street;
    const isFetchingAddress = useAddressLookup({ position: mapPosition, text: formData.recipient.street,
        savedPosition: savedAddress, savedText: savedStreet, searchText, retryKey: lookupRetry,
        lookupSavedAddress: requiresDeliveryPin,
        onPosition: setMapPosition, onAddress: data => setFormData(prev => ({ ...prev, recipient: { ...prev.recipient, ...addressFields(data) } })) });

    useEffect(() => {
        if (missingDeliveryPin) setMapOpen(true);
    }, [missingDeliveryPin]);

    const locateMe = () => {
        if (locating) return;
        setLocationError("");
        if (!navigator.geolocation) {
            setLocationError("Location access is unavailable. Choose your delivery location on the map.");
            return;
        }
        setLocating(true);
        navigator.geolocation.getCurrentPosition(
            ({ coords }) => {
                setMapPosition({ lat: coords.latitude, lng: coords.longitude });
                setLocating(false);
            },
            error => {
                setLocationError(error.code === 1 ? "Location access was denied. Allow access or choose your location on the map." : "Could not find your location. Try again or choose a point on the map.");
                setLocating(false);
            },
            { timeout: 10000, maximumAge: 60000, enableHighAccuracy: true },
        );
    };
    const openDeliveryMap = () => {
        setMapOpen(true);
        mapRef.current?.scrollIntoView({ block: "center" });
        mapRef.current?.querySelector("summary")?.focus({ preventScroll: true });
    };

    const handleChange = (e) => {
        const { name, value } = e.target;
        if (name.includes("recipient.")) {
            const field = name.split(".")[1];
            setFormData((prev) => ({
                ...prev,
                recipient: { ...prev.recipient, [field]: value },
            }));
        } else if (name.includes("payment.")) {
            const field = name.split(".")[1];
            setFormData((prev) => ({
                ...prev,
                payment: { ...prev.payment, [field]: value },
            }));
        } else {
            setFormData((prev) => ({
                ...prev,
                [name]:
                    name === "taxAmount"
                        ? Number(value)
                        : value,
            }));
        }
    };

    useEffect(() => {
        if (settingsData?.settings && appliedSettings.current !== settingsData.settings) {
            const firstLoad = !appliedSettings.current;
            appliedSettings.current = settingsData.settings;
            const res = settingsData;
            const defaultFee = Number(res.settings.shippingFee) || 0;
            setBaseShippingFee(defaultFee);
            setAdvShippingConfig(res.settings.advancedShipping || null);

            setFormData((prev) => ({
                ...prev,
                taxAmount: Number(res.settings.taxAmount) || 0,
                shippingMethod: res.settings.shippingMethod || "standard",
            }));
            const activeMethods = (res.settings.paymentMethods || []).filter(method => method.isActive);
            setAvailablePaymentMethods(activeMethods);
            setFormData(prev => ({
                ...prev,
                payment: { ...prev.payment, method: !firstLoad && activeMethods.some(method => method.title === prev.payment.method)
                    ? prev.payment.method : activeMethods[0]?.title || "COD" },
            }));
            setSettingsLoaded(true);
        }
    }, [settingsLoaded, settingsData]);

    const hydratedUser = useRef(user?._id);
    useEffect(() => {
        if (!user || hydratedUser.current === user._id) return;
        hydratedUser.current = user._id;
        setFormData(prev => ({ ...prev, recipient: savedRecipient(user) }));
        setMapPosition(validPosition(user.addresses?.[0]));
    }, [user]);

    const [showAddressPrompt, setShowAddressPrompt] = useState(false);
    const [pendingOrderData, setPendingOrderData] = useState(null);
    const { updateUser } = useUpdateUser();
    const closeAddressPrompt = () => {
        if (orderLock.current) return;
        setShowAddressPrompt(false);
        setPendingOrderData(null);
        setSubmissionError("");
    };
    useDialog(showAddressPrompt, closeAddressPrompt, dialogRef);

    // A profile refresh may supply coordinates after the initial address response.
    useEffect(() => {
        if (formData.recipient.street === savedStreet && validPosition(savedAddress)) {
            setMapPosition(prev => validPosition(prev) ? prev : validPosition(savedAddress));
        }
    }, [savedAddress, savedStreet, formData.recipient.street]);

    const processOrder = async (orderData, savePermanently) => {
        if (!settingsReady || shippingFee === null || !prescriptionAllowed || orderLock.current || !orderData) return;
        orderLock.current = true;
        setSubmissionError("");
        setOrderStage(savePermanently ? "Saving address..." : "Placing order...");
        try {
            if (savePermanently && user) {
                const updatedUser = {
                    ...user,
                    addresses: [
                        {
                            ...(user.addresses?.[0] || {}),
                            street: orderData.recipient.street,
                            addressLine2: orderData.recipient.addressLine2,
                            city: orderData.recipient.city,
                            state: orderData.recipient.state,
                            postalCode: orderData.recipient.postalCode,
                            country: orderData.recipient.country,
                            lat: orderData.recipient.lat,
                            lng: orderData.recipient.lng,
                        },
                        ...(user.addresses?.slice(1) || [])
                    ]
                };
                const updateFormData = new FormData();
                updateFormData.append("data", JSON.stringify(updatedUser));
                const res = await updateUser({ userId: user._id, user: updateFormData });
                if (!res?.success || !res?.user) {
                    setSubmissionError("Address could not be saved. Try again or use it just for this order.");
                    return;
                }
                dispatch(loginSuccess(res.user));
            }

            setOrderStage("Placing order...");
            let rejectedMessage = "";
            const response = await placeOrder(orderData, {
                onError: error => {
                    if ([400, 403, 409, 422].includes(error.response?.status)) {
                        rejectedMessage = error.response?.data?.message || "Review your order details and try again.";
                    }
                    if (error.response?.status === 409 && prescription.data?.status === "approved") void prescription.refetch();
                },
            });
            if (response?.success && response?.order?._id) {
                setShowAddressPrompt(false);
                dispatch(consumeCheckoutItems({ items: orderData.items }));

                navigate("/orders/success", {
                    state: { orderId: response.order._id },
                });
            } else {
                void prescription.refetch();
                setSubmissionError(rejectedMessage || "Order placement could not be confirmed. Check My Orders before retrying the same checkout.");
            }
        } catch {
            setSubmissionError("Checkout could not be completed. Check My Orders before retrying the same checkout.");
        } finally {
            orderLock.current = false;
            setOrderStage("");
        }
    };

    const handleSubmit = async (e) => {
        e.preventDefault();
        if (!settingsReady || shippingUnavailable || !prescriptionAllowed || orderLock.current || showAddressPrompt || invalidCart) return;

        setTouched(Object.fromEntries(Object.keys(requiredDetails).map(field => [field, true])));
        const firstError = Object.keys(fieldErrors)[0];
        if (firstError) {
            document.getElementById(`checkout-${firstError}`)?.focus();
            return;
        }

        // Filter out mock products (like "fbt-1" from Frequently Bought Together)
        // to prevent MongoDB cast errors on the backend
        const validItems = items.filter(item => /^[0-9a-fA-F]{24}$/.test(item._id));

        if (validItems.length === 0) return;

        if (missingDeliveryPin) {
            openDeliveryMap();
            return;
        }

        const formattedItems = validItems.map((item) => ({
            product: item._id,
            variantId: item.variantId,
            variantName: item.variantName,
            quantity: item.quantity,
            price: item.price,
            totalAmount: item.totalPrice,
        }));

        const validTotalAmount = validItems.reduce((sum, item) => sum + item.totalPrice, 0);

        const orderData = {
            userId: user?._id,
            recipient: {
                ...formData.recipient,
                lat: deliveryPin?.lat,
                lng: deliveryPin?.lng,
            },
            items: formattedItems,
            taxAmount: Number(formData.taxAmount) || 0,
            shippingFee,
            shippingMethod: formData.shippingMethod,
            grandTotal:
                (validTotalAmount || 0) +
                (Number(formData.taxAmount) || 0) +
                (shippingFee || 0),
            payment: formData.payment,
            status: "pending",
        };

        if (user && hasDeliveryAddressChanged(savedAddress, orderData.recipient)) {
            setPendingOrderData(orderData);
            setShowAddressPrompt(true);
        } else {
            processOrder(orderData, false);
        }
    };

    if (items.length === 0) {
        return (
            <div className="min-h-[85vh] flex flex-col items-center justify-center bg-gray-50 px-4">
                <div className="w-24 h-24 bg-primary-pale rounded-full flex items-center justify-center mb-6">
                    <Wallet className="text-primary-dark" size={40} />
                </div>
                <h2 className="text-2xl font-black text-gray-900 mb-2">
                    Checkout is empty
                </h2>
                <p className="text-gray-500 font-bold mb-8 text-center max-w-sm">
                    You haven't selected any items for checkout yet. Let's find something you need!
                </p>
                <Link
                    to="/products"
                    className="bg-primary text-white px-8 py-3.5 rounded-xl text-sm font-black uppercase tracking-widest hover:bg-primary-dark transition-all shadow-md hover:shadow-lg hover:-translate-y-0.5"
                >
                    Browse Medicines
                </Link>
            </div>
        );
    }

    if (!user || hydratedUser.current !== user._id) return <PageLoading variant="form" />;

    const checkingPrescription = prescription.isFetching || (prescription.isPending && !prescription.isPaused);
    const shippingText = !settingsReady ? "Waiting for delivery rates" : missingDeliveryPin
        ? (isFetchingAddress ? "Calculating…" : "Location required") : shippingUnavailable ? "Rate unavailable" : moneyLabel(shippingFee);
    const blockedReason = invalidCart ? "Some selected items are unavailable. Return to your cart to review them."
        : !settingsReady ? (settingsUnavailable ? "Retry loading delivery and payment settings to continue." : "Loading delivery and payment options…")
        : missingDeliveryPin ? (isFetchingAddress ? "Finding your delivery location…" : "Choose your delivery location to calculate shipping.")
        : shippingUnavailable ? "Delivery rates are unavailable. Retry settings to continue."
        : !prescriptionAllowed ? (prescription.isPaused ? "Reconnect to check your prescription requirements."
            : checkingPrescription ? "Checking prescription requirements. You can review your details while we check."
            : "Complete the prescription step before placing your order.")
        : "";

    return (
        <div className="bg-gray-50 min-h-[85vh] py-5 lg:py-9">
            <div className="site-shell">
                <Link to="/cart" className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-primary-dark hover:underline">
                    <ArrowLeft size={17} aria-hidden="true" /> Back to cart
                </Link>
                <header className="mb-5 mt-2 flex flex-wrap items-end justify-between gap-3 lg:mb-7">
                    <div>
                        <h1 className="text-2xl font-bold text-gray-900 sm:text-3xl">Checkout</h1>
                        <p className="mt-1 text-sm text-gray-600">Review your delivery details and payment before placing your order.</p>
                    </div>
                    <a href="#order-summary" className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-primary/30 bg-white px-3 text-sm font-semibold text-primary-dark lg:hidden">
                        Order summary · {totalQuantity} {totalQuantity === 1 ? "item" : "items"}
                    </a>
                </header>

                <div className="grid min-w-0 grid-cols-1 items-start gap-5 lg:grid-cols-12 lg:gap-7">
                    <form id="checkout-form" onSubmit={handleSubmit} noValidate className="min-w-0 space-y-5 lg:col-span-7 xl:col-span-8">
                        <fieldset disabled={isLoading || showAddressPrompt} className="min-w-0 space-y-5">
                            <section className="rounded-2xl border border-gray-200 bg-white p-4 sm:p-6">
                                <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
                                    <div className="flex items-center gap-3">
                                        <div className="grid size-10 shrink-0 place-items-center rounded-xl bg-primary-pale text-primary-dark"><Truck size={20} aria-hidden="true" /></div>
                                        <div><h2 className="text-lg font-bold text-gray-900">Delivery details</h2><p className="text-sm text-gray-600">Where should we deliver your order?</p></div>
                                    </div>
                                    {savedAddress?.street && !hasDeliveryAddressChanged(savedAddress, { ...formData.recipient, ...deliveryPin }) &&
                                        <span className="inline-flex items-center gap-1 rounded-full bg-primary-pale px-3 py-1 text-xs font-semibold text-primary-dark"><CheckCircle2 size={14} aria-hidden="true" /> Saved address</span>}
                                </div>
                                <h3 className="mb-3 text-sm font-semibold text-gray-900">Contact information</h3>
                                <div className="grid min-w-0 grid-cols-1 gap-4 md:grid-cols-2">
                                    <CheckoutInput label="Full name" name="name" icon={<User size={16} />} value={formData.recipient.name}
                                        onChange={handleChange} onBlur={() => touchField("name")} error={fieldError("name")} autoComplete="name" placeholder="Enter your full name" />
                                    <CheckoutInput label="Phone number" name="phone" icon={<Phone size={16} />} value={formData.recipient.phone}
                                        onChange={handleChange} onBlur={() => touchField("phone")} error={fieldError("phone")} type="tel" autoComplete="tel" placeholder="03XX-XXXXXXX" />
                                </div>
                                <div className="my-5 border-t border-gray-200" />
                                <h3 className="mb-3 text-sm font-semibold text-gray-900">Delivery address</h3>
                                <div className="grid min-w-0 grid-cols-1 gap-4 md:grid-cols-2">
                                    <div className="min-w-0 md:col-span-2">
                                        <CheckoutInput label="Street address" name="street" icon={<Home size={16} />} value={formData.recipient.street}
                                            onChange={handleChange} onBlur={() => touchField("street")} error={fieldError("street")} autoComplete="address-line1" placeholder="House / building number, street name" />
                                    </div>
                                    <CheckoutInput label="Apartment / suite" name="addressLine2" icon={<Building size={16} />} value={formData.recipient.addressLine2}
                                        onChange={handleChange} autoComplete="address-line2" placeholder="Flat or unit number" required={false} />
                                    <CheckoutInput label="City" name="city" icon={<MapPin size={16} />} value={formData.recipient.city}
                                        onChange={handleChange} onBlur={() => touchField("city")} error={fieldError("city")} autoComplete="address-level2" placeholder="e.g. Islamabad" />
                                    <CheckoutInput label="State / province" name="state" icon={<Map size={16} />} value={formData.recipient.state}
                                        onChange={handleChange} autoComplete="address-level1" placeholder="e.g. Islamabad Capital Territory" required={false} />
                                    <CheckoutInput label="Postal code" name="postalCode" icon={<MapPin size={16} />} value={formData.recipient.postalCode}
                                        onChange={handleChange} autoComplete="postal-code" placeholder="e.g. 44000" required={false} />
                                </div>
                                <details ref={mapRef} open={mapOpen} onToggle={event => setMapOpen(event.currentTarget.open)}
                                    className="mt-5 rounded-xl border border-gray-200 px-3 sm:px-4">
                                    <summary className="min-h-12 cursor-pointer py-3 text-sm font-semibold text-primary-dark">
                                        {usingSavedPin ? "Saved delivery location · Change on map" : deliveryPin ? "Delivery location · Check or change pin" : "Choose a delivery pin on the map"}
                                    </summary>
                                    <div className="space-y-3 border-t border-gray-100 pb-4 pt-3">
                                        <p role="status" className="text-sm leading-relaxed text-gray-600">
                                            {usingSavedPin ? "Shipping uses your saved location." : isFetchingAddress && !deliveryPin ? "Finding your delivery address…" : deliveryPin ? "Check that the pin matches your delivery address." : requiresDeliveryPin ? "We need your delivery location to calculate shipping. Choose a point on the map or use Locate me." : "You can pin your address to help with delivery."}
                                        </p>
                                        {advShippingConfig?.freeDeliveryEnabled && <p className="text-sm font-medium text-primary-dark">Free delivery within {advShippingConfig.freeDeliveryRadiusKm ?? 3} km of our store.</p>}
                                        <div className="flex flex-wrap items-center gap-2">
                                            <button type="button" onClick={locateMe} disabled={locating}
                                                className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-primary/40 px-3 text-sm font-semibold text-primary-dark hover:bg-primary-pale disabled:opacity-60">
                                                {locating ? <Loader2 className="motion-safe:animate-spin" size={16} /> : <MapPin size={16} aria-hidden="true" />}
                                                {locating ? "Locating…" : "Locate me"}
                                            </button>
                                            {missingDeliveryPin && !isFetchingAddress && formData.recipient.street.trim().length >= 5 &&
                                                <button type="button" onClick={() => setLookupRetry(prev => prev + 1)} className="min-h-11 px-3 text-sm font-semibold text-primary-dark underline">Retry address lookup</button>}
                                        </div>
                                        {locationError && <p role="alert" className="text-sm text-red-700">{locationError}</p>}
                                        {mapOpen && <div className="h-52 overflow-hidden rounded-xl border border-gray-200 relative z-0">
                                            <LocationPicker position={mapPosition} setPosition={position => { setLocationError(""); setMapPosition(position); }} className="h-full" />
                                        </div>}
                                    </div>
                                </details>
                                {usingSavedPin && !mapOpen && <p className="mt-2 flex items-center gap-1.5 text-sm text-primary-dark"><CheckCircle2 size={15} aria-hidden="true" /> Shipping uses your saved location.</p>}
                            </section>

                            <section className="rounded-2xl border border-gray-200 bg-white p-4 sm:p-6">
                                <div className="mb-4 flex items-center gap-3">
                                    <div className="grid size-10 shrink-0 place-items-center rounded-xl bg-primary-pale text-primary-dark"><CreditCard size={20} aria-hidden="true" /></div>
                                    <div><h2 id="payment-heading" className="text-lg font-bold text-gray-900">Payment method</h2><p className="text-sm text-gray-600">Choose how you would like to pay.</p></div>
                                </div>
                                {!settingsReady ? <p role="status" className="text-sm text-gray-600">{settingsUnavailable ? "Payment options are unavailable. Retry in the order summary." : "Loading payment options…"}</p> :
                                    <div role="radiogroup" aria-labelledby="payment-heading" className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2">
                                        {availablePaymentMethods.length > 0 ? availablePaymentMethods.map(method => (
                                            <PaymentCard key={method.title} active={formData.payment.method === method.title}
                                                onClick={() => setFormData(prev => ({ ...prev, payment: { ...prev.payment, method: method.title } }))}
                                                title={method.title === "COD" ? "Cash on delivery (COD)" : method.title}
                                                description={method.information || (method.title === "COD" ? "Pay when you receive your order." : "")}
                                                icon={method.image ? <img src={method.image} alt="" className="size-6 object-contain" /> : <CreditCard size={20} />} />
                                        )) : <PaymentCard active={formData.payment.method === "COD"}
                                            onClick={() => setFormData(prev => ({ ...prev, payment: { ...prev.payment, method: "COD" } }))}
                                            title="Cash on delivery (COD)" description="Pay when you receive your order." icon={<Wallet size={20} />} />}
                                    </div>}
                            </section>
                        </fieldset>
                    </form>

                    <aside id="order-summary" aria-labelledby="summary-heading" tabIndex={-1} className="min-w-0 scroll-mt-28 lg:col-span-5 xl:col-span-4">
                        <div className="rounded-2xl border border-gray-200 bg-white p-4 sm:p-6 lg:sticky lg:top-28">
                            <div className="mb-4 flex items-center justify-between gap-3">
                                <div><h2 id="summary-heading" className="text-lg font-bold text-gray-900">Order summary</h2><p className="mt-1 text-sm text-gray-600">{totalQuantity} {totalQuantity === 1 ? "item" : "items"} selected</p></div>
                                <Link to="/cart" className="inline-flex min-h-11 items-center text-sm font-semibold text-primary-dark hover:underline">Edit cart</Link>
                            </div>
                            <ul aria-label="Selected products" className="max-h-80 divide-y divide-gray-100 overflow-y-auto pr-1">
                                {items.map(item => <li key={item.cartKey || (item._id + ":" + (item.variantId || ""))} className="flex min-w-0 items-start justify-between gap-3 py-3">
                                    <div className="flex min-w-0 items-start gap-3">
                                        {item.image && <img src={item.image} alt="" loading="lazy" decoding="async" className="size-11 shrink-0 rounded-lg border border-gray-100 object-contain" />}
                                        <div className="min-w-0"><p className="break-words text-sm font-semibold text-gray-900">{item.name}</p>
                                            {item.variantName && <p className="break-words text-xs text-gray-600">{item.variantName}</p>}
                                            <p className="mt-1 text-xs text-gray-600">{item.quantity} × {moneyLabel(item.price)}</p>
                                        </div>
                                    </div>
                                    <span className="shrink-0 text-sm font-semibold tabular-nums text-gray-900">{moneyLabel(item.totalPrice)}</span>
                                </li>)}
                            </ul>
                            <dl className="mt-3 space-y-3 border-t border-gray-200 pt-4 text-sm">
                                <div className="flex justify-between gap-3"><dt className="text-gray-600">Subtotal</dt><dd className="font-semibold tabular-nums">{moneyLabel(totalAmount)}</dd></div>
                                <div className="flex justify-between gap-3"><dt className="text-gray-600">Tax</dt><dd className="font-semibold tabular-nums">{settingsReady ? moneyLabel(formData.taxAmount) : "Pending"}</dd></div>
                                <div className="flex items-start justify-between gap-3"><dt className="text-gray-600">Shipping</dt><dd className="text-right font-semibold tabular-nums" aria-live="polite">{shippingText}</dd></div>
                            </dl>
                            <div className="my-4 flex flex-wrap items-baseline justify-between gap-2 rounded-xl bg-primary-pale px-4 py-3 text-primary-dark">
                                <span className="text-sm font-semibold">Grand total</span>
                                <span className="text-xl font-bold tabular-nums" aria-live="polite">{!settingsReady || missingDeliveryPin || shippingUnavailable ? "Pending shipping" : moneyLabel(grandTotal)}</span>
                            </div>
                            {settingsReady && <p className="mb-4 flex items-center gap-2 text-sm text-gray-700"><Wallet size={16} aria-hidden="true" className="shrink-0 text-primary-dark" />{formData.payment.method === "COD" ? "Pay on delivery (COD)" : formData.payment.method}</p>}

                            <CheckoutPrescriptionNotice key={JSON.stringify(prescriptionItems)}
                                status={prescription} upload={uploadPrescription} items={prescriptionItems} userId={user?._id} />
                            {prescriptionAllowed && prescription.data?.status === "not_required" && <p className="mb-3 flex items-center gap-2 text-sm text-primary-dark"><CheckCircle2 size={16} aria-hidden="true" /> No prescription required</p>}
                            {(settingsUnavailable || shippingUnavailable) && <div role="alert" className="mb-3 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800">
                                {shippingUnavailable ? "Could not calculate shipping for this order." : "Delivery and payment settings could not be loaded."}
                                <button type="button" onClick={() => retrySettings()} disabled={settingsFetching} className="mt-1 block min-h-11 font-semibold underline">{settingsFetching ? "Retrying…" : "Retry settings"}</button>
                            </div>}
                            {!showAddressPrompt && submissionError && <div role="alert" className="mb-3 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800">
                                {submissionError} {submissionError.includes("Check My Orders") && <Link to="/orders" className="font-semibold underline">View My Orders</Link>}
                            </div>}
                            {blockedReason && <div id="checkout-blocked" className="mb-3 rounded-lg bg-gray-50 p-3 text-sm leading-relaxed text-gray-700">
                                <p role="status">{blockedReason}</p>
                                {missingDeliveryPin && !invalidCart && <button type="button" onClick={openDeliveryMap} className="min-h-11 font-semibold text-primary-dark underline">Choose location</button>}
                            </div>}
                            <button type="submit" form="checkout-form"
                                disabled={isLoading || showAddressPrompt || !settingsReady || !prescriptionAllowed || missingDeliveryPin || shippingUnavailable || invalidCart}
                                aria-describedby={blockedReason ? "checkout-blocked" : undefined}
                                className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-primary-dark px-4 py-3 text-base font-semibold text-white hover:bg-primary disabled:cursor-not-allowed disabled:bg-gray-200 disabled:text-gray-600">
                                {isLoading ? <><Loader2 className="motion-safe:animate-spin" size={18} aria-hidden="true" />{orderStage}</> :
                                    checkingPrescription && settingsReady && !missingDeliveryPin && !prescriptionAllowed ? <><Loader2 className="motion-safe:animate-spin" size={18} aria-hidden="true" />Checking prescription…</> : "Place order"}
                            </button>
                            <div className="mt-3 flex items-center justify-center gap-1.5 text-xs text-gray-600">
                                <ShieldCheck size={15} className="text-primary-dark" aria-hidden="true" /> Secure checkout
                            </div>
                        </div>
                    </aside>
                </div>
            </div>

            {showAddressPrompt && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" data-dialog-backdrop>
                    <div ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby="new-address-title" tabIndex={-1}
                        className="max-h-[calc(100dvh-2rem)] w-full max-w-md overflow-y-auto rounded-2xl bg-white p-5 shadow-2xl sm:p-7">
                        <div className="mb-4 grid size-11 place-items-center rounded-xl bg-primary-pale text-primary-dark"><MapPin size={23} aria-hidden="true" /></div>
                        <h2 id="new-address-title" className="text-xl font-bold text-gray-900">New address detected</h2>
                        <p className="mt-2 text-sm leading-relaxed text-gray-600">Save this address to your profile for future orders, or use it only for this order.</p>
                        {pendingOrderData && <p className="my-4 break-words rounded-lg bg-gray-50 p-3 text-sm text-gray-800">
                            {[pendingOrderData.recipient.street, pendingOrderData.recipient.addressLine2, pendingOrderData.recipient.city, pendingOrderData.recipient.state, pendingOrderData.recipient.postalCode].filter(Boolean).join(", ")}
                        </p>}
                        {orderStage && <p role="status" className="mb-3 font-semibold text-primary-dark">{orderStage}</p>}
                        {submissionError && <p role="alert" className="mb-3 text-sm text-red-800">{submissionError}</p>}
                        <div className="mt-4 flex flex-col gap-2">
                            <button type="button" onClick={() => processOrder(pendingOrderData, true)} disabled={isLoading || !settingsReady || shippingFee === null || !prescriptionAllowed}
                                className="min-h-12 rounded-xl bg-primary-dark px-3 text-sm font-semibold text-white hover:bg-primary disabled:opacity-50">Save address and place order</button>
                            <button type="button" onClick={() => processOrder(pendingOrderData, false)} disabled={isLoading || !settingsReady || shippingFee === null || !prescriptionAllowed}
                                className="min-h-12 rounded-xl border border-gray-300 px-3 text-sm font-semibold text-gray-800 hover:bg-gray-50 disabled:opacity-50">Use this address for this order</button>
                            <button type="button" onClick={closeAddressPrompt} disabled={isLoading}
                                className="min-h-11 text-sm font-semibold text-gray-600 hover:underline disabled:opacity-50">Back to checkout</button>
                        </div>
                        {!prescriptionAllowed && !isLoading && <p role="status" className="mt-3 text-sm text-gray-600">Return to checkout to review your prescription status.</p>}
                    </div>
                </div>
            )}

            <p role="status" className="sr-only">{orderStage}</p>
        </div>
    );
};

const CheckoutInput = ({ label, name, value, onChange, onBlur, placeholder, icon, error, autoComplete, type = "text", required = true }) => (
    <FormField id={`checkout-${name}`} error={error} className="min-w-0 space-y-1.5">
        <FieldLabel className="flex flex-wrap items-baseline gap-1.5 text-sm font-semibold text-gray-800">
            {label}{required ? <span className="text-red-600" aria-hidden="true">*</span> : <span className="text-xs font-normal text-gray-500">(optional)</span>}
        </FieldLabel>
        <div className="relative">
            <div className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-500" aria-hidden="true">{icon}</div>
            <FieldControl required={required} type={type} name={`recipient.${name}`} value={value || ""} onChange={onChange}
                onBlur={onBlur} autoComplete={autoComplete} placeholder={placeholder}
                className={`min-h-12 w-full rounded-xl border bg-white py-3 pl-10 pr-3 text-base text-gray-900 placeholder:text-gray-400 focus:border-primary focus:outline-2 focus:outline-primary/40 ${error ? "border-red-500" : "border-gray-300"}`} />
        </div>
    </FormField>
);

const PaymentCard = ({ active, onClick, title, description, icon }) => (
    <label className={`flex min-h-16 min-w-0 cursor-pointer items-center gap-3 rounded-xl border p-3 focus-within:ring-2 focus-within:ring-primary-dark ${active ? "border-primary bg-primary-pale/50" : "border-gray-200 bg-white hover:border-primary"}`}>
        <input type="radio" name="checkout-payment" checked={active} onChange={onClick} className="size-4 shrink-0 accent-primary-dark" />
        <div className="grid size-9 shrink-0 place-items-center rounded-lg bg-white text-primary-dark" aria-hidden="true">{icon}</div>
        <div className="min-w-0">
            <span className="block break-words text-sm font-semibold text-gray-900">{title}</span>
            {description && <span className="mt-1 block break-words text-xs leading-relaxed text-gray-600">{description}</span>}
        </div>
    </label>
);

export default CheckoutPage;
