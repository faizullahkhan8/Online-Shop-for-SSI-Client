import { useLayoutEffect, useRef, useState, useTransition } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { Home, List, ShoppingCart, FileText, User, LoaderCircle } from "lucide-react";
import { useSelector } from "react-redux";

const MobileBottomNav = ({ onProfileLogin }) => {
    const location = useLocation();
    const navigate = useNavigate();
    const [isPending, startTransition] = useTransition();
    const [destination, setDestination] = useState(null);
    const pendingPath = useRef(null);
    const isAuthenticated = useSelector((state) => state.auth.isAuthenticated);
    const cartItems = useSelector((state) => state.cart.items || []);
    const cartCount = cartItems.reduce((acc, item) => acc + (item.quantity || 1), 0);

    const navItems = [
        { path: "/", icon: Home, label: "Home" },
        { path: "/categories", icon: List, label: "Categories" },
        { path: "/cart", icon: ShoppingCart, label: "Cart", badge: cartCount },
        { path: "/upload-prescription", icon: FileText, label: "Upload Rx" },
        { path: "/profile", icon: User, label: "Profile" },
    ];

    useLayoutEffect(() => {
        if (!isPending) pendingPath.current = null;
    }, [isPending]);

    const openItem = (event, item) => {
        if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.altKey || event.ctrlKey || event.shiftKey) return;
        event.preventDefault();

        const { path } = item;
        const previousDestination = pendingPath.current;
        if (previousDestination === path) return;

        if (path === "/profile" && !isAuthenticated) {
            onProfileLogin();
            return;
        }

        const sameUrl = location.pathname === path && !location.search && !location.hash;
        if (sameUrl && !previousDestination) return;

        setDestination(item);
        pendingPath.current = path;
        startTransition(() => {
            navigate(path, { replace: Boolean(previousDestination) });
        });
    };

    return (
        <nav aria-label="Store navigation" className="md:hidden fixed bottom-4 left-4 right-4 z-50">
            <span className="sr-only" role="status">
                {isPending && destination && `Opening ${destination.label}…`}
            </span>
            <div className="bg-white border border-gray-100 shadow-[0_8px_24px_rgba(0,0,0,0.10)] rounded-2xl flex items-center justify-between px-2 py-2">
                {navItems.map((item) => {
                    const Icon = item.icon;
                    const isActive = location.pathname === item.path || location.pathname.startsWith(`${item.path}/`);
                    const isOpening = isPending && destination?.path === item.path;

                    return (
                        <Link
                            key={item.path}
                            to={item.path}
                            onClick={(event) => openItem(event, item)}
                            aria-current={isActive ? "page" : undefined}
                            aria-disabled={isOpening || undefined}
                            aria-label={isOpening ? `Opening ${item.label}` : undefined}
                            className="relative flex min-w-0 flex-1 flex-col items-center justify-center h-12 rounded-xl touch-manipulation active:bg-primary/10 focus-visible:outline-2 focus-visible:outline-primary group"
                        >
                            <div
                                className={`flex items-center justify-center w-[34px] h-[30px] rounded-full motion-safe:transition-colors motion-safe:duration-150 ${
                                    isOpening
                                        ? "bg-primary/10 text-primary"
                                        : isActive
                                            ? "bg-[#1E5128] text-white shadow-md -translate-y-1"
                                            : "text-gray-500 group-hover:bg-gray-100"
                                }`}
                            >
                                {isOpening
                                    ? <LoaderCircle size={18} className="motion-safe:animate-spin" aria-hidden="true" />
                                    : <Icon size={18} strokeWidth={isActive ? 2.5 : 2} aria-hidden="true" />}
                                {item.badge > 0 && (
                                    <span className="absolute top-0 right-1 w-4 h-4 bg-[#74AA34] text-white text-xs font-bold flex items-center justify-center rounded-full border-2 border-white shadow-sm">
                                        {item.badge}
                                    </span>
                                )}
                            </div>
                            <span
                                className={`text-[10px] min-[360px]:text-xs font-bold mt-0.5 whitespace-nowrap ${
                                    isActive || isOpening ? "text-[#1E5128]" : "text-gray-600"
                                }`}
                            >
                                {isOpening ? "Opening…" : item.label}
                            </span>
                        </Link>
                    );
                })}
            </div>
        </nav>
    );
};

export default MobileBottomNav;
