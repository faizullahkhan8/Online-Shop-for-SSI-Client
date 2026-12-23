import { usePendingActions } from "../hooks/usePendingActions";
import { useSavedUser } from "../hooks/useSavedUser.js";
import { useAddressLookup } from "../hooks/useAddressLookup.js";
import { validPosition, samePosition, addressFields } from "../utils/location.js";
import { FormField, FieldLabel, FieldControl } from "../UI/FormField";
import { useState, useEffect, useRef } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { uploadCheckoutPrescription, useUploadPrescription } from "../api/hooks/prescription.api.js";
import { toast } from "react-toastify";
import {
    ChevronRight,
    UploadCloud,
    CheckCircle2,
    Image as ImageIcon,
    Loader,
    MapPin,
    User,
    Phone,
    X,
    FileText,
    AlertCircle
} from "lucide-react";
import { useDispatch } from "react-redux";
import LocationPicker from "../Components/LocationPicker.jsx";
import { useUpdateUser } from "../api/hooks/user.api";
import { loginSuccess } from "../store/slices/authSlice";

function CheckoutPrescriptionUpload({ items, returnTo }) {
    const user = useSavedUser();
    const navigate = useNavigate();
    const queryClient = useQueryClient();
    const { pending, run } = usePendingActions();
    const [error, setError] = useState("");
    const submit = event => {
        event.preventDefault();
        const form = new FormData(event.currentTarget);
        form.set("items", JSON.stringify(items));
        return run("upload", "Uploading prescription…", async () => {
            setError("");
            try {
                const result = await uploadCheckoutPrescription(form);
                queryClient.setQueryData(["prescriptions", "checkout", user._id, items], result);
                queryClient.invalidateQueries({ queryKey: ["prescriptions", "checkout"] });
                toast.success("Prescription submitted for pharmacy review.");
                navigate(returnTo, { replace: true });
            } catch (requestError) {
                setError(requestError.response?.data?.message || "Could not confirm the upload. Check your prescription status in checkout before retrying.");
            }
        });
    };
    return <section className="site-shell py-8">
        <div className="mx-auto max-w-xl space-y-4 rounded-2xl border bg-white p-5 sm:p-7">
            <Link to={user ? returnTo : "/cart"} className="text-sm font-semibold text-primary-dark underline">{user && returnTo === "/checkout" ? "Back to checkout" : "Back to cart"}</Link>
            <h1 className="text-2xl font-bold">Upload prescription for checkout</h1>
            <p className="text-sm text-gray-700">The pharmacy will review the prescription for the products and quantities in your checkout.</p>
            {user ? <form className="space-y-4" onSubmit={submit}>
                <label className="block text-sm font-semibold">Prescription image
                    <input required type="file" name="image" accept="image/jpeg,image/png,image/webp" disabled={Boolean(pending.upload)}
                        className="mt-2 block w-full rounded-lg border p-3 text-sm" />
                </label>
                <p className="text-xs text-gray-600">JPEG, PNG or WebP, up to 5 MB.</p>
                {error && <p role="alert" className="text-sm text-red-800">{error}</p>}
                <button type="submit" disabled={Boolean(pending.upload)} className="min-h-11 rounded-lg bg-primary-dark px-4 text-sm font-semibold text-white disabled:opacity-60">
                    {pending.upload || "Submit for review"}
                </button>
            </form> : <p role="status" className="text-sm">Sign in from your cart to upload a prescription for checkout.</p>}
        </div>
    </section>;
}

const GeneralPrescriptionUpload = () => {
    const [imagePreview, setImagePreview] = useState(null);
    const [file, setFile] = useState(null);

    const { uploadPrescription } = useUploadPrescription();
    const { pending, run, isLocked } = usePendingActions();
    const stage = pending.prescription;
    const loading = Boolean(stage);
    const [submissionError, setSubmissionError] = useState("");
    const { updateUser } = useUpdateUser();
    const navigate = useNavigate();
    const dispatch = useDispatch();
    const user = useSavedUser();

    const [name, setName] = useState(user?.name || "");
    const [phone, setPhone] = useState(user?.phone || "");

    // Auto-fill from DB address if available
    const [addressText, setAddressText] = useState(() => {
        if (user?.addresses?.[0]) {
            const addr = user.addresses[0];
            return [addr.street, addr.city, addr.country].filter(Boolean).join(", ");
        }
        return "";
    });

    const [mapPosition, setMapPosition] = useState(() => validPosition(user?.addresses?.[0]));
    const [resolvedAddress, setResolvedAddress] = useState(null);
    const savedText = [user?.addresses?.[0]?.street, user?.addresses?.[0]?.city, user?.addresses?.[0]?.country].filter(Boolean).join(", ");
    const isFetchingAddress = useAddressLookup({ position: mapPosition, text: addressText,
        savedPosition: user?.addresses?.[0], savedText, onPosition: setMapPosition, onAddress: data => { setAddressText(data.display_name); setResolvedAddress({ ...addressFields(data), ...mapPosition }); } });

    const handleFileChange = (e) => {
        const selectedFile = e.target.files[0];
        if (selectedFile) {
            setFile(selectedFile);
            setImagePreview(URL.createObjectURL(selectedFile));
        }
    };

    const handleRemove = () => {
        setFile(null);
        setImagePreview(null);
    };

    const [showAddressPrompt, setShowAddressPrompt] = useState(false);
    const [pendingFormData, setPendingFormData] = useState(null);

    const hydratedUser = useRef(user?._id);
    useEffect(() => {
        if (!user || hydratedUser.current === user._id) return;
        hydratedUser.current = user._id;
        setName(prev => prev || user.name || ""); setPhone(prev => prev || user.phone || ""); setAddressText(prev => prev || savedText);
        setMapPosition(prev => prev || validPosition(user.addresses?.[0]));
    }, [user, savedText]);

    const isDifferentLocation = () => {
        if (!user) return false;
        const dbAddr = user?.addresses?.[0];
        if (!dbAddr) return true;

        // Normalize text to compare
        const dbAddrText = [dbAddr.street, dbAddr.city, dbAddr.country].filter(Boolean).join(", ").trim();
        const currentText = (addressText || "").trim();

        if (currentText !== dbAddrText) return true;

        if (!samePosition(mapPosition, dbAddr)) return true;

        return false;
    };

    const [uploadProgress, setUploadProgress] = useState(0);

    const processPrescription = (formData, savePermanently) => run("prescription", savePermanently ? "Saving address…" : "Uploading prescription…", async setStage => {
        setSubmissionError("");
        try {
            setUploadProgress(0);
            if (savePermanently && user) {
                const updatedUser = {
                    ...user,
                    addresses: [
                        {
                            ...(samePosition(mapPosition, user.addresses?.[0]) ? user.addresses[0] : { city: "", state: "", postalCode: "", country: "", addressLine2: "" }),
                            ...(resolvedAddress && samePosition(mapPosition, resolvedAddress) ? resolvedAddress : {}),
                            street: addressText,
                            lat: mapPosition.lat,
                            lng: mapPosition.lng,
                        },
                        ...(user.addresses?.slice(1) || [])
                    ]
                };
                const updateFormData = new FormData();
                updateFormData.append("data", JSON.stringify(updatedUser));
                const res = await updateUser({ userId: user._id, user: updateFormData });
                if (!res?.success || !res?.user) {
                    setSubmissionError("Address could not be saved. Try again or use it just for this request.");
                    return;
                }
                dispatch(loginSuccess(res.user));
            }

            setStage("Uploading prescription…");
            const response = await uploadPrescription(formData, ({ loaded, total }) => {
                if (!Number.isFinite(total) || total <= 0) return;
                const percent = Math.min(100, Math.round((loaded * 100) / total));
                setUploadProgress(percent);
                if (percent === 100) setStage("Submitting prescription…");
            });

            if (response?.success) {
                setShowAddressPrompt(false);
                toast.success("Prescription submitted successfully!");
                navigate("/");
            } else {
                setSubmissionError("Submission could not be confirmed. Contact the pharmacy before submitting again.");
            }
        } catch (error) {
            setSubmissionError(error.response?.data?.message || "Submission could not be confirmed. Contact the pharmacy before submitting again.");
        } finally {
            setUploadProgress(0);
        }
    });

    const handlePlaceOrder = async () => {
        if (isLocked("prescription") || showAddressPrompt) return;
        if (!file) {
            toast.error("Please upload a prescription image.");
            return;
        }

        if (!name || !phone || !mapPosition) {
            toast.error("Name, Phone, and Delivery Location are required.");
            return;
        }

        const formData = new FormData();
        formData.append("image", file);
        formData.append("notes", "Prescription order request");
        formData.append("name", name);
        formData.append("phone", phone);
        formData.append("address_text", addressText);
        formData.append("address_lat", mapPosition.lat);
        formData.append("address_lng", mapPosition.lng);

        if (user && isDifferentLocation()) {
            setPendingFormData(formData);
            setShowAddressPrompt(true);
        } else {
            processPrescription(formData, false);
        }
    };

    return (
        <div className="bg-gray-50 min-h-[85vh] pb-20">
            {/* Header Section */}
            <div className="bg-white border-b border-gray-200 pt-6 pb-10">
                <div className="site-shell">
                    <div className="flex items-center gap-2 text-xs font-bold text-gray-400 uppercase tracking-wider mb-6">
                        <Link to="/" className="hover:text-primary transition-colors">Home</Link>
                        <ChevronRight size={14} />
                        <span className="text-primary-dark">Prescription</span>
                    </div>

                    <div className="flex flex-col md:flex-row md:items-center justify-between gap-6">
                        <div>
                            <div className="flex items-center gap-3 mb-2">
                                <div className="w-12 h-12 bg-primary-pale rounded-2xl flex items-center justify-center">
                                    <FileText size={24} className="text-primary-dark" />
                                </div>
                                <h1 className="text-3xl md:text-4xl font-black text-gray-900 tracking-tight">Upload Prescription</h1>
                            </div>
                            <p className="text-gray-500 font-bold max-w-xl text-sm md:text-base ml-15">
                                Securely upload your doctor's prescription. Our certified pharmacists will review it and deliver your medicines directly to your door.
                            </p>
                        </div>
                    </div>
                </div>
            </div>

            <div className="site-shell mt-8">
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">

                    {/* Left Column: Upload & Guidelines */}
                    <div className="lg:col-span-6 space-y-6">

                        {/* The Uploader Box */}
                        <div className="bg-white rounded-3xl p-6 shadow-sm border border-gray-100">
                            <h2 className="text-xl font-black text-gray-900 mb-4 flex items-center gap-2">
                                1. Upload Document
                            </h2>

                            {!imagePreview ? (
                                <div className="w-full relative border-2 border-dashed border-primary-light bg-primary-pale/30 rounded-2xl p-8 flex flex-col items-center justify-center text-center group transition-colors hover:bg-primary-pale/60 min-h-[300px]">
                                    <input
                                        type="file"
                                        accept="image/*"
                                        className="absolute inset-0 w-full h-full opacity-0 cursor-pointer z-10"
                                        onChange={handleFileChange}
                                    />
                                    <div className="w-20 h-20 bg-white shadow-sm rounded-full flex items-center justify-center text-primary mb-6 group-hover:scale-110 transition-transform duration-300">
                                        <UploadCloud size={32} />
                                    </div>
                                    <h3 className="text-lg font-black text-primary-dark mb-2">Tap to Upload Image</h3>
                                    <p className="text-sm font-bold text-gray-500 max-w-xs">
                                        Supported formats: JPG, PNG, WEBP.
                                    </p>
                                </div>
                            ) : (
                                <div className="w-full relative rounded-2xl overflow-hidden border-2 border-primary shadow-sm bg-gray-50 flex items-center justify-center min-h-[300px] p-2">
                                    <img src={imagePreview} alt="Prescription" className="max-h-[400px] w-auto object-contain rounded-xl" />

                                    <button
                                        onClick={handleRemove}
                                        className="absolute top-4 right-4 w-10 h-10 bg-white/90 backdrop-blur-md rounded-full shadow-lg flex items-center justify-center text-red-500 hover:text-white hover:bg-red-500 transition-colors z-20 cursor-pointer"
                                        title="Remove Image"
                                    >
                                        <X size={20} />
                                    </button>
                                </div>
                            )}
                        </div>

                        {/* Guidelines Box */}
                        <div className="bg-white rounded-3xl p-6 shadow-sm border border-gray-100">
                            <h3 className="text-sm font-black text-gray-900 uppercase tracking-widest mb-4 flex items-center gap-2">
                                <AlertCircle size={18} className="text-amber-500" /> Image Guidelines
                            </h3>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                <div className="flex gap-3 bg-gray-50 p-3 rounded-xl border border-gray-100">
                                    <CheckCircle2 size={20} className="text-primary shrink-0" />
                                    <span className="text-xs font-bold text-gray-600">Ensure the doctor's name and clinic details are visible.</span>
                                </div>
                                <div className="flex gap-3 bg-gray-50 p-3 rounded-xl border border-gray-100">
                                    <CheckCircle2 size={20} className="text-primary shrink-0" />
                                    <span className="text-xs font-bold text-gray-600">Patient name and date must be clearly readable.</span>
                                </div>
                                <div className="flex gap-3 bg-gray-50 p-3 rounded-xl border border-gray-100">
                                    <CheckCircle2 size={20} className="text-primary shrink-0" />
                                    <span className="text-xs font-bold text-gray-600">The entire document should be in the frame.</span>
                                </div>
                                <div className="flex gap-3 bg-gray-50 p-3 rounded-xl border border-gray-100">
                                    <CheckCircle2 size={20} className="text-primary shrink-0" />
                                    <span className="text-xs font-bold text-gray-600">Avoid blurry, dark, or heavily cropped photos.</span>
                                </div>
                            </div>
                        </div>

                    </div>

                    {/* Right Column: Details & Submission */}
                    <div className="lg:col-span-6">
                        <div className="bg-white border border-gray-100 rounded-3xl shadow-xl shadow-primary-pale/40 p-6 md:p-8 sticky top-28">
                            <h2 className="text-xl font-black text-gray-900 mb-6 flex items-center gap-2">
                                2. Delivery Details
                            </h2>

                            <div className="space-y-5">
                                {/* Name Input */}
                                <FormField className="flex flex-col gap-2">
                                    <FieldLabel className="text-xs font-bold text-gray-500 uppercase tracking-wider flex items-center gap-2">
                                        <User size={14} className="text-primary" /> Full Name
                                    </FieldLabel>
                                    <FieldControl
                                        type="text"
                                        value={name}
                                        onChange={(e) => setName(e.target.value)}
                                        placeholder="Enter your full name"
                                        className="bg-gray-50 border-2 border-gray-100 rounded-xl p-3.5 text-sm font-bold outline-none focus:border-primary focus:bg-white transition-all w-full"
                                    />
                                </FormField>

                                {/* Phone Input */}
                                <FormField className="flex flex-col gap-2">
                                    <FieldLabel className="text-xs font-bold text-gray-500 uppercase tracking-wider flex items-center gap-2">
                                        <Phone size={14} className="text-primary" /> Phone Number
                                    </FieldLabel>
                                    <FieldControl
                                        type="tel"
                                        value={phone}
                                        onChange={(e) => setPhone(e.target.value)}
                                        placeholder="03XX-XXXXXXX"
                                        className="bg-gray-50 border-2 border-gray-100 rounded-xl p-3.5 text-sm font-bold outline-none focus:border-primary focus:bg-white transition-all w-full"
                                    />
                                </FormField>

                                {/* Map Picker */}
                                <div className="flex flex-col gap-2 pt-2 pb-2">
                                    <div className="flex items-center justify-between">
                                        <label className="text-xs font-bold text-gray-500 uppercase tracking-wider flex items-center gap-2">
                                            <span>Pin Exact Location</span>
                                            {isFetchingAddress && <Loader size={12} className="animate-spin text-primary" />}
                                        </label>
                                        <button
                                            type="button"
                                            onClick={() => {
                                                if ("geolocation" in navigator) {
                                                    navigator.geolocation.getCurrentPosition(
                                                        (pos) => setMapPosition({ lat: pos.coords.latitude, lng: pos.coords.longitude }),
                                                        () => alert("Unable to detect location. Allow location access or select a point on the map."),
                                                            { timeout: 10000, maximumAge: 60000, enableHighAccuracy: true }
                                                    );
                                                }
                                            }}
                                            className="text-xs font-bold text-blue-600 hover:text-blue-700 bg-blue-50 hover:bg-blue-100 px-3 py-1 rounded-full transition-colors flex items-center gap-1"
                                        >
                                            <MapPin size={12} />
                                            Locate Me
                                        </button>
                                    </div>
                                    <div className="rounded-xl overflow-hidden border-2 border-gray-100 shadow-sm h-48 relative z-0">
                                        <LocationPicker position={mapPosition} setPosition={setMapPosition} />
                                    </div>
                                </div>

                                {/* Address Input */}
                                <FormField className="flex flex-col gap-2">
                                    <FieldLabel className="text-xs font-bold text-gray-500 uppercase tracking-wider flex items-center gap-2">
                                        <MapPin size={14} className="text-primary" /> Delivery Address
                                        {isFetchingAddress && <Loader size={12} className="animate-spin text-primary ml-auto" />}
                                    </FieldLabel>
                                    <FieldControl as="textarea"
                                        value={addressText}
                                        onChange={(e) => setAddressText(e.target.value)}
                                        placeholder="Building, Street, Area..."
                                        className="bg-gray-50 border-2 border-gray-100 rounded-xl p-3.5 text-sm font-bold outline-none focus:border-primary focus:bg-white transition-all w-full resize-none h-24"
                                    />
                                    <p className="text-xs font-bold text-gray-400 mt-[-4px]">
                                        * Automatically filled when you drop the pin on the map.
                                    </p>
                                </FormField>
                            </div>

                            <div className="mt-8 border-t-2 border-dashed border-gray-100 pt-6">
                                <button
                                    onClick={handlePlaceOrder}
                                    disabled={loading || !imagePreview}
                                    className={`w-full relative overflow-hidden py-4 rounded-xl text-sm font-black uppercase tracking-widest transition-all shadow-md flex justify-center items-center gap-2 cursor-pointer ${
                                        !imagePreview
                                            ? "bg-gray-100 text-gray-400 shadow-none cursor-not-allowed"
                                            : "bg-primary text-white hover:bg-primary-dark hover:shadow-lg hover:-translate-y-0.5"
                                    }`}
                                >
                                    {/* Progress Bar Background Fill */}
                                    {loading && uploadProgress > 0 && (
                                        <div
                                            className="absolute top-0 left-0 h-full bg-primary-dark opacity-50 transition-all duration-300 ease-out"
                                            style={{ width: `${uploadProgress}%` }}
                                        />
                                    )}

                                    <div className="relative z-10 flex items-center gap-2">
                                        {loading ? (
                                            <>
                                                <Loader size={18} className="motion-safe:animate-spin" />
                                                {uploadProgress > 0 && uploadProgress < 100 ? `Uploading ${uploadProgress}%` : stage}
                                            </>
                                        ) : (
                                            "Submit Prescription"
                                        )}
                                    </div>
                                </button>
                                {!imagePreview && (
                                    <p className="text-center text-xs font-bold text-amber-500 mt-3">
                                        * Please upload a prescription image to proceed.
                                    </p>
                                )}
                            </div>
                        </div>
                    </div>

                </div>
            </div>

            {/* Address Prompt Modal */}
            <p role="status" className="sr-only">{stage}</p>
            {!showAddressPrompt && submissionError && <p role="alert" className="site-shell pb-4 text-sm text-red-800">{submissionError}</p>}
            {showAddressPrompt && (
                <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm">
                    <div className="bg-white rounded-3xl p-6 md:p-8 max-w-md w-full shadow-2xl animate-in fade-in zoom-in duration-200">
                        <div className="w-12 h-12 bg-primary-pale rounded-full flex items-center justify-center mb-5">
                            <MapPin className="text-primary" size={24} />
                        </div>
                        <h2 className="text-xl font-black text-gray-900 mb-2">New Address Detected</h2>
                        <p className="text-sm font-bold text-gray-500 mb-8">
                            You've entered a delivery address that is different from your saved profile. Would you like to save this new address permanently?
                        </p>
                        {submissionError && <p role="alert" className="mb-3 text-sm text-red-800">{submissionError}</p>}
                        <div className="flex flex-col gap-3">
                            <button
                                onClick={() => processPrescription(pendingFormData, true)}
                                disabled={loading}
                                className="w-full relative overflow-hidden bg-primary text-white py-3.5 rounded-xl text-sm font-black uppercase tracking-widest hover:bg-primary-dark transition-all cursor-pointer disabled:opacity-80"
                            >
                                {/* Progress Bar */}
                                {loading && uploadProgress > 0 && (
                                    <div
                                        className="absolute top-0 left-0 h-full bg-primary-dark opacity-50 transition-all duration-300 ease-out"
                                        style={{ width: `${uploadProgress}%` }}
                                    />
                                )}
                                <div className="relative z-10 flex items-center justify-center gap-2">
                                    {loading ? (
                                        <>
                                            <Loader size={18} className="motion-safe:animate-spin" />
                                            {uploadProgress > 0 && uploadProgress < 100 ? `Uploading ${uploadProgress}%` : stage}
                                        </>
                                    ) : (
                                        "Save Permanently & Submit"
                                    )}
                                </div>
                            </button>
                            <button
                                onClick={() => processPrescription(pendingFormData, false)}
                                disabled={loading}
                                className="w-full bg-gray-100 text-gray-700 py-3.5 rounded-xl text-sm font-black uppercase tracking-widest hover:bg-gray-200 transition-all cursor-pointer disabled:opacity-50"
                            >
                                Just for this Request
                            </button>
                            <button
                                onClick={() => setShowAddressPrompt(false)}
                                disabled={loading}
                                className="w-full bg-transparent text-gray-400 py-2 mt-2 rounded-xl text-xs font-bold uppercase tracking-widest hover:text-gray-600 transition-all cursor-pointer"
                            >
                                Cancel
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
};

export default function UploadPrescription() {
    const { state } = useLocation();
    return Array.isArray(state?.prescriptionLines) && state.prescriptionLines.length
        ? <CheckoutPrescriptionUpload items={state.prescriptionLines} returnTo={state.fromCart ? "/cart" : "/checkout"} />
        : <GeneralPrescriptionUpload />;
}
