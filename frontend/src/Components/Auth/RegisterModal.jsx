import { useAddressLookup } from "../../hooks/useAddressLookup.js";
import { addressFields, validPosition } from "../../utils/location.js";
import { createPortal } from "react-dom";
import { useDialog } from "../../hooks/useDialog";
import { useEffect, useId, useState, useRef } from "react";
import { X, User, Phone, Mail, MapPin, Loader2, ChevronRight, CheckCircle2, ShieldCheck } from "lucide-react";
import { useDispatch } from "react-redux";
import { loginSuccess } from "../../store/slices/authSlice.js";
import { useRegisterUser, useVerifyPhone, useResendOTP, useUpdateUser } from "../../api/hooks/user.api";
import { toast } from "react-toastify";
import LocationPicker from "../LocationPicker.jsx";
import PasswordField from "./PasswordField.jsx";

const deliveryFields = [
    { key: "street", label: "Street Address", hint: "123 Main Street", autoComplete: "address-line1", required: true },
    { key: "addressLine2", label: "Apartment, Suite, Unit, etc.", hint: "Apartment 4B", autoComplete: "address-line2" },
    { key: "city", label: "City", hint: "Islamabad", autoComplete: "address-level2", required: true },
    { key: "state", label: "State / Province / Region", hint: "Punjab", autoComplete: "address-level1", required: true },
    { key: "postalCode", label: "Postal Code / ZIP Code", hint: "44000", autoComplete: "postal-code", required: true },
];

const otpDigits = value => value.replace(/\D/g, "").slice(0, 6);

const RegisterModal = ({ isOpen, onClose, onSuccess, onSwitchToLogin, initialUserId, initialChannel }) => {
    const panelRef = useRef(null);
    const headingRef = useRef(null);
    const id = useId();
    useDialog(isOpen, onClose, panelRef);
    const dispatch = useDispatch();
    const { registerUser, loading: registering } = useRegisterUser();

    // Steps: 1 = Details, 2 = OTP, 3 = Address
    const [step, setStep] = useState(initialUserId ? 2 : 1);
    const [deliveryMessage, setDeliveryMessage] = useState("");
    const [verificationChannel, setVerificationChannel] = useState(initialChannel || "sms");
    const [emailError, setEmailError] = useState("");

    // Form State
    const [name, setName] = useState("");
    const [phone, setPhone] = useState("");
    const [email, setEmail] = useState("");
    const [password, setPassword] = useState("");
    const [confirmPassword, setConfirmPassword] = useState("");
    const [otp, setOtp] = useState("");
    const [userId, setUserId] = useState(initialUserId || null);
    
    // Address State
    const [mapPosition, setMapPosition] = useState(null);
    const [registrationAddress, setRegistrationAddress] = useState({});
    const editedAddress = useRef(new Set());
    const { updateUser, loading: savingAddress } = useUpdateUser();
    const isFetchingAddress = useAddressLookup({
        position: mapPosition,
        onAddress: data => {
            const detected = addressFields(data, { streetOnly: true });
            const edits = editedAddress.current;
            setRegistrationAddress(previous => {
                const autofill = Object.entries(detected).filter(([key]) => !edits.has(key));
                return { ...previous, ...Object.fromEntries(autofill) };
            });
        },
    });

    useEffect(() => {
        if (isOpen && step > 1) {
            panelRef.current.scrollTop = 0;
            headingRef.current.focus({ preventScroll: true });
        }
    }, [isOpen, step]);

    const { verifyPhone, loading: verifying } = useVerifyPhone();
    const { resendOTP, loading: resending } = useResendOTP();
    const loading = registering || verifying || resending || savingAddress;

    const handleSendOTP = async (e) => {
        e.preventDefault();
        if (!email.trim() || email.trim().toLowerCase().endsWith("@user.medicare.com")) {
            setEmailError("Enter your own email address.");
            return;
        }
        if (!name.trim() || !phone.trim() || !password || !confirmPassword) {
            toast.error("All fields are required.");
            return;
        }

        if (password !== confirmPassword) {
            toast.error("Passwords do not match.");
            return;
        }
        
        const response = await registerUser({
            name,
            email: email.trim(),
            password,
            phone,
        });

        if (response?.success && response.userId) {
            setUserId(response.userId);
            setVerificationChannel(response.channel ?? "sms");
            setDeliveryMessage(response.message);
            setStep(2);
        }
    };

    const handleResendOTP = async () => {
        if (!userId) return;
        const response = await resendOTP({ userId });
        if (response?.channel) setVerificationChannel(response.channel);
        if (response?.message) {
            setDeliveryMessage(response.message);
            if (response.success) setOtp("");
        }
    };

    const handleVerifyOTP = async (e) => {
        e.preventDefault();
        if (otp.length !== 6) {
            toast.error("Please enter the complete 6-digit OTP.");
            return;
        }

        const response = await verifyPhone({ userId, otp });
        
        if (response?.success) {
            dispatch(loginSuccess(response.user));
            setStep(3); // Move to address step
        }
    };

    const handleCompleteRegistration = async event => {
        event.preventDefault();
        const address = Object.fromEntries(Object.entries(registrationAddress).map(([key, value]) => [key, value.trim()]));
        const missing = deliveryFields.find(field => field.required && !address[field.key]);
        if (missing) { toast.error(`Enter your ${missing.label.toLowerCase()}.`); return; }
        const data = new FormData();
        data.append("data", JSON.stringify({ addresses: [{ ...address, ...validPosition(mapPosition) }] }));
        const result = await updateUser({ userId, user: data });
        if (result?.success) {
            dispatch(loginSuccess(result.user));
            onSuccess();
        }
    };

    if (!isOpen) return null;

    return createPortal(
        <div className={`fixed inset-0 z-[1001] flex justify-center p-4 sm:items-center sm:p-6 ${step === 2 ? "items-start" : "items-center"}`}>
            <div data-dialog-backdrop="" aria-hidden="true" className="absolute inset-0 bg-black/50 backdrop-blur-sm transition-opacity" onClick={onClose} />
            
            <div ref={panelRef} role="dialog" aria-modal="true" aria-labelledby={`${id}-title`} tabIndex={-1}
                className={`max-h-[calc(100dvh-2rem)] overflow-y-auto overscroll-contain relative bg-white rounded-3xl shadow-2xl w-full animate-in fade-in zoom-in duration-300 motion-reduce:animate-none ${step === 2 ? "max-w-sm" : "max-w-md"}`}>
                {/* Close Button */}
                <button 
                    aria-label="Close registration"
                    onClick={onClose}
                    className="absolute top-4 right-4 w-11 h-11 bg-gray-50 hover:bg-gray-100 text-gray-500 rounded-full flex items-center justify-center transition-colors z-10 cursor-pointer"
                >
                    <X size={18} />
                </button>

                {/* Content */}
                <div className={step === 2 ? "p-4 sm:p-6" : "p-5 sm:p-8"}>
                    {/* Header */}
                    <div className={step === 2 ? "mb-4 space-y-1 pr-12" : "mb-6 flex flex-col items-center text-center"}>
                        {step !== 2 && <div className="mb-3 flex size-12 items-center justify-center rounded-2xl bg-primary-pale">
                            <ShieldCheck className="text-primary" size={24} aria-hidden="true" />
                        </div>}
                        <h2 id={`${id}-title`} ref={headingRef} tabIndex={-1} className={`${step === 2 ? "text-xl" : "text-2xl"} font-black text-gray-900 tracking-tight focus:outline-none`}>
                            {step === 1 ? "Create Account" : step === 2 ? (verificationChannel === "email" ? "Verify Email" : "Verify Phone") : "Delivery Address"}
                        </h2>
                        <p aria-live={step === 2 ? "polite" : undefined} className="mt-1 text-sm text-gray-600">
                            {step === 1 ? "Join us and start shopping for healthcare essentials." : step === 2 ? (deliveryMessage || "Enter a verification code, or request a new code below.") : "Set your default delivery location."}
                        </p>
                    </div>

                    {/* Step 1: Details */}
                    {step === 1 && (
                        <form onSubmit={handleSendOTP} className="space-y-4">
                            <div className="space-y-1.5">
                                <label htmlFor="registermodal-field-1" className="text-xs font-bold text-gray-500 uppercase tracking-wider">Full Name *</label>
                                <div className="relative">
                                    <User className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400" size={18} />
                                    <input id="registermodal-field-1"
                                        type="text"
                                        required
                                        placeholder="Enter your name"
                                        className="w-full h-12 pl-11 pr-4 bg-gray-50 border-2 border-gray-100 rounded-xl text-sm font-bold text-gray-900 placeholder:text-gray-400 focus:outline-none focus:border-primary focus:bg-white transition-all"
                                        value={name}
                                        onChange={(e) => setName(e.target.value)}
                                        disabled={loading}
                                    />
                                </div>
                            </div>

                            <div className="space-y-1.5">
                                <label htmlFor="registermodal-field-2" className="text-xs font-bold text-gray-500 uppercase tracking-wider">Phone Number *</label>
                                <div className="relative">
                                    <Phone className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400" size={18} />
                                    <input id="registermodal-field-2"
                                        type="tel"
                                        required
                                        placeholder="03XX-XXXXXXX"
                                        className="w-full h-12 pl-11 pr-4 bg-gray-50 border-2 border-gray-100 rounded-xl text-sm font-bold text-gray-900 placeholder:text-gray-400 focus:outline-none focus:border-primary focus:bg-white transition-all disabled:opacity-50 disabled:cursor-not-allowed"
                                        value={phone}
                                        onChange={(e) => setPhone(e.target.value)}
                                        disabled={loading}
                                    />
                                </div>
                            </div>

                            <div className="space-y-1.5">
                                <label htmlFor="registermodal-field-3" className="text-xs font-bold text-gray-500 uppercase tracking-wider flex justify-between">
                                    Email Address *
                                </label>
                                <div className="relative">
                                    <Mail className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400" size={18} />
                                    <input id="registermodal-field-3"
                                        type="email"
                                        required
                                        autoComplete="email"
                                        maxLength={254}
                                        aria-invalid={emailError ? true : undefined}
                                        aria-describedby={emailError ? `${id}-email-error` : undefined}
                                        onInvalid={() => setEmailError(email.trim() ? "Enter a valid email address." : "Email address is required.")}
                                        placeholder="name@example.com"
                                        className="w-full h-12 pl-11 pr-4 bg-gray-50 border-2 border-gray-100 rounded-xl text-sm font-bold text-gray-900 placeholder:text-gray-400 focus:outline-none focus:border-primary focus:bg-white transition-all disabled:opacity-50 disabled:cursor-not-allowed"
                                        value={email}
                                        onChange={(e) => { setEmail(e.target.value); setEmailError(""); }}
                                        disabled={loading}
                                    />
                                </div>
                                {emailError && <p id={`${id}-email-error`} role="alert" className="text-sm text-red-700">{emailError}</p>}
                            </div>

                            <PasswordField autoComplete="new-password"
                                placeholder="Create a password" value={password}
                                onChange={event => setPassword(event.target.value)} disabled={loading} />
                            <PasswordField label="Confirm Password" autoComplete="new-password"
                                placeholder="Confirm your password" value={confirmPassword}
                                onChange={event => setConfirmPassword(event.target.value)} disabled={loading} />

                            <button
                                type="submit"
                                disabled={loading || !name || !phone || !password || !confirmPassword}
                                className="w-full h-12 mt-6 bg-primary text-white rounded-xl font-black text-sm uppercase tracking-widest shadow-md hover:bg-primary-dark hover:shadow-lg hover:-translate-y-0.5 transition-all flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
                            >
                                {loading ? (
                                    <>
                                        <Loader2 className="animate-spin" size={18} /> Saving details...
                                    </>
                                ) : (
                                    <>
                                        Continue <ChevronRight size={18} />
                                    </>
                                )}
                            </button>
                            
                            <div className="mt-6 text-center border-t border-gray-100 pt-6">
                                <p className="text-sm font-bold text-gray-500">
                                    Already have an account?{" "}
                                    <button
                                        type="button"
                                        onClick={onSwitchToLogin}
                                        disabled={loading}
                                        className="text-primary hover:text-primary-dark transition-colors cursor-pointer"
                                    >
                                        Log in
                                    </button>
                                </p>
                            </div>
                        </form>
                    )}

                    {/* Step 2: OTP */}
                    {step === 2 && (
                        <form onSubmit={handleVerifyOTP} className="space-y-3">
                            <label className="block space-y-1 text-sm font-semibold text-gray-800">
                                <span>Six-digit code</span>
                                <input type="text" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" required
                                    value={otp} readOnly={loading} placeholder="000000"
                                    onChange={event => setOtp(otpDigits(event.target.value))}
                                    onPaste={event => {
                                        if (loading) return;
                                        event.preventDefault();
                                        setOtp(otpDigits(event.clipboardData.getData("text")));
                                    }}
                                    className="h-11 w-full rounded-xl border border-gray-300 bg-gray-50 px-3 text-center font-mono text-lg font-semibold tracking-[0.35em] text-gray-900 focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/25"
                                />
                            </label>
                            <button
                                type="submit"
                                disabled={loading || otp.length !== 6}
                                className="w-full h-12 bg-primary text-white rounded-xl font-black text-sm uppercase tracking-widest shadow-md hover:bg-primary-dark transition-all flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
                            >
                                {verifying ? (
                                    <>
                                        <Loader2 className="animate-spin" size={18} /> Verifying code...
                                    </>
                                ) : (
                                    "Verify OTP"
                                )}
                            </button>
                            
                            <div className="flex flex-wrap justify-between gap-x-3">
                                <button type="button" onClick={handleResendOTP} disabled={loading}
                                    className="min-h-11 text-sm font-semibold text-primary-dark hover:underline disabled:opacity-50">
                                    {resending ? "Sending…" : "Resend code"}
                                </button>
                                <button
                                    type="button"
                                    onClick={onSwitchToLogin}
                                    disabled={loading}
                                    className="min-h-11 text-sm font-semibold text-gray-600 hover:underline"
                                >
                                    Return to login
                                </button>
                            </div>
                        </form>
                    )}

                    {/* Step 3: Address */}
                    {step === 3 && (
                        <form onSubmit={handleCompleteRegistration} className="space-y-4">
                            <div className="space-y-2">
                                <p className="flex items-center gap-2 text-sm font-semibold text-gray-800">
                                    <MapPin size={16} aria-hidden="true" /> Pin your location (optional)
                                </p>
                                <LocationPicker position={mapPosition} setPosition={setMapPosition} locateLabel="Locate me" className="h-40 sm:h-48" />
                                <p role="status" className="text-sm text-gray-600">
                                    {isFetchingAddress ? "Looking up your address…" : "Use Locate me to fill available details, or enter your address below."}
                                </p>
                            </div>

                            <div className="grid gap-3 sm:grid-cols-2">
                                {deliveryFields.map(({ key, label, hint, autoComplete, required }) => (
                                    <label key={key} className={`block min-w-0 space-y-1 text-sm font-semibold text-gray-800 ${key === "street" || key === "addressLine2" ? "sm:col-span-2" : ""}`}>
                                        <span>{label} {required ? "*" : <span className="font-normal text-gray-500">(optional)</span>}</span>
                                        <input name={key} autoComplete={autoComplete} placeholder={hint} required={required}
                                            value={registrationAddress[key] ?? ""} disabled={savingAddress}
                                            onChange={event => {
                                                const value = event.target.value;
                                                editedAddress.current.add(key);
                                                setRegistrationAddress(previous => ({ ...previous, [key]: value }));
                                            }}
                                            className="h-11 w-full rounded-xl border border-gray-300 bg-gray-50 px-3 text-base text-gray-900 focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/25"
                                        />
                                    </label>
                                ))}
                            </div>

                            <button
                                type="submit"
                                disabled={savingAddress}
                                className="w-full h-12 mt-4 bg-primary text-white rounded-xl font-black text-sm uppercase tracking-widest shadow-md hover:bg-primary-dark transition-all flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
                            >
                                {loading ? <Loader2 className="animate-spin" size={18} /> : (
                                    <><CheckCircle2 size={18} /> Complete Setup</>
                                )}
                            </button>
                        </form>
                    )}

                </div>
            </div>
        </div>
    , document.body);
};

export default RegisterModal;
