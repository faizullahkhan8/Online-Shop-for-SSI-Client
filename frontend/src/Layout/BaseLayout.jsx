import { Suspense } from "react";
import RouteLoading from "../Components/UI/PageLoading";
import { useEffect, useState } from "react";
import { Outlet, useLocation, useNavigate } from "react-router-dom";
import { useSelector } from "react-redux";
import Header from "../Components/Bars/Header";
import Footer from "../Components/Home/Footer";
import MobileBottomNav from "../Components/Bars/MobileBottomNav";
import GlobalWhatsappFab from "../Components/HomeSections/GlobalWhatsappFab";
import { useSocket, SOCKET_EVENTS } from "../context/SocketContext";
import { toast } from "react-toastify";
import { Package, FileText } from "lucide-react";
import { useReturnUpdates } from "../hooks/useReturnUpdates";

const BaseLayout = () => {
    useEffect(() => {
        document.dispatchEvent(new Event("zada:storefront-ready"));
    }, []);

    const { socket, isConnected } = useSocket();
    useReturnUpdates(socket, isConnected);
    const navigate = useNavigate();
    const location = useLocation();
    const isAuthenticated = useSelector((state) => state.auth.isAuthenticated);
    const [checkoutLoginKey, setCheckoutLoginKey] = useState(null);
    const [profileLogin, setProfileLogin] = useState(false);
    const fromCheckoutLink = location.pathname === "/cart" && location.state?.checkoutLogin === true;

    const proceedToCheckout = () => {
        if (isAuthenticated) {
            navigate("/checkout");
        } else {
            setCheckoutLoginKey(location.key);
        }
    };

    const finishCheckoutLogin = (succeeded) => {
        setCheckoutLoginKey(null);
        if (succeeded) {
            navigate("/checkout", { replace: fromCheckoutLink });
        } else if (fromCheckoutLink) {
            navigate(location, { replace: true, state: null });
        }
    };

    const finishProfileLogin = (succeeded) => {
        setProfileLogin(false);
        if (succeeded) navigate("/profile");
    };

    useEffect(() => {
        if (!socket) return;

        const handleOrderStatus = (data) => {
            const status = data?.order?.status || "updated";
            const orderId = data?.order?._id ? `#${data.order._id.toString().slice(-6).toUpperCase()}` : "Order";

            toast.info(
                <div className="flex flex-col gap-1 cursor-pointer" onClick={() => navigate("/orders")}>
                    <div className="flex items-center gap-2 font-bold text-gray-900">
                        <Package size={15} className="text-primary" />
                        <span>{orderId} Status: {status.toUpperCase()}</span>
                    </div>
                    <p className="text-xs text-gray-600">
                        Your order status has been updated. Tap to view your orders.
                    </p>
                </div>,
                { autoClose: 5000 }
            );
        };

        const handlePrescriptionStatus = (data) => {
            const status = data?.prescription?.status || "updated";

            toast.info(
                <div className="flex flex-col gap-1 cursor-pointer">
                    <div className="flex items-center gap-2 font-bold text-gray-900">
                        <FileText size={15} className="text-emerald-600" />
                        <span>Prescription Status: {status.toUpperCase()}</span>
                    </div>
                    <p className="text-xs text-gray-600">
                        Our pharmacist has updated your prescription request.
                    </p>
                </div>,
                { autoClose: 5000 }
            );
        };

        socket.on(SOCKET_EVENTS.ORDER_STATUS_UPDATED, handleOrderStatus);
        socket.on(SOCKET_EVENTS.PRESCRIPTION_STATUS_UPDATED, handlePrescriptionStatus);

        return () => {
            socket.off(SOCKET_EVENTS.ORDER_STATUS_UPDATED, handleOrderStatus);
            socket.off(SOCKET_EVENTS.PRESCRIPTION_STATUS_UPDATED, handlePrescriptionStatus);
        };
    }, [socket, navigate]);

    return (
        <div className="min-h-screen flex flex-col font-sans selection:bg-primary/10 selection:text-primary">
            <Header
                checkoutLogin={checkoutLoginKey === location.key || fromCheckoutLink}
                onFinishCheckoutLogin={finishCheckoutLogin}
                onCheckout={proceedToCheckout}
                profileLogin={profileLogin}
                onFinishProfileLogin={finishProfileLogin}
            />

            <main className="flex-1 bg-surface text-slate-900 pb-20 md:pb-0">
                <Suspense fallback={<RouteLoading />}>
                    <Outlet context={proceedToCheckout} />
                </Suspense>
            </main>

            <Footer />

            <MobileBottomNav onProfileLogin={() => setProfileLogin(true)} />
            <GlobalWhatsappFab />
        </div>
    );
};

export default BaseLayout;
