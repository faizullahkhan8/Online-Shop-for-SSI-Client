import { useLayoutEffect, useRef, useState } from "react";
import { toast } from "react-toastify";
import LoginModal from "./LoginModal";
import RegisterModal from "./RegisterModal";
import PasswordRecoveryModal from "./PasswordRecoveryModal";
import { useVerificationChannels } from "../../api/hooks/settings.api";

export default function AuthDialogs({ initialMode, onClose, onSuccess, checkout }) {
    const [mode, setMode] = useState(initialMode);
    const [unverifiedUserId, setUnverifiedUserId] = useState(null);
    const [pendingChannel, setPendingChannel] = useState(null);
    const [loginIdentifier, setLoginIdentifier] = useState("");
    const { data: channels } = useVerificationChannels();
    const [recoveryChannel, setRecoveryChannel] = useState("sms");
    const active = useRef(false);

    useLayoutEffect(() => {
        active.current = true;
        return () => { active.current = false; };
    }, []);

    const close = () => {
        active.current = false;
        onClose();
    };
    const complete = () => {
        if (active.current) {
            active.current = false;
            (onSuccess ?? onClose)();
        }
    };

    if (mode === "recovery") {
        return (
            <PasswordRecoveryModal
                channel={recoveryChannel}
                onClose={close}
                onBack={() => setMode("login")}
                onReset={(phone) => {
                    if (!active.current) return;
                    setLoginIdentifier(phone);
                    setMode("login");
                    toast.success("Password updated. Log in with your new password.");
                }}
            />
        );
    }

    return mode === "register" ? (
        <RegisterModal
            isOpen
            initialUserId={unverifiedUserId}
            initialChannel={pendingChannel}
            onClose={close}
            onSuccess={complete}
            onSwitchToLogin={() => {
                setUnverifiedUserId(null);
                setPendingChannel(null);
                setMode("login");
            }}
        />
    ) : (
        <LoginModal
            isOpen
            checkout={checkout}
            initialIdentifier={loginIdentifier}
            onForgotPassword={channels?.recovery ? () => {
                setRecoveryChannel(channels.recovery);
                setMode("recovery");
            } : undefined}
            onClose={close}
            onSuccess={complete}
            onSwitchToRegister={() => setMode("register")}
            onRequireVerification={(userId, channel) => {
                setUnverifiedUserId(userId);
                setPendingChannel(channel);
                setMode("register");
            }}
        />
    );
}
