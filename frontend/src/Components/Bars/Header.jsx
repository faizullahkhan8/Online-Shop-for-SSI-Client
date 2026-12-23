import { dashboardRoles } from "../../utils/staffAccess";
import {
    Search,
    User,
    ShoppingCart,
    Heart,
    Menu,
    LogOut,
    LayoutDashboard,
    ChevronDown,
    Package,
    ShieldCheck,
    FileText,
    Clock,
    PhoneCall,
} from "lucide-react";
import { useState, useEffect } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useDispatch, useSelector } from "react-redux";
import { useLogoutUser } from "../../api/hooks/user.api";
import { useGetAllCategories } from "../../api/hooks/category.api";
import { useGetMenus } from "../../api/hooks/menu.api";
import { useGetHomePage } from "../../api/hooks/homePage.api";
import { logout } from "../../store/slices/authSlice";
import MobileSideBar from "./MobileSideBar";
import DesktopCatalogNav from "./DesktopCatalogNav";
import CartDrawer from "../CartDrawer";
import WishlistDrawer from "../WishlistDrawer";
import OrdersDrawer from "../OrdersDrawer";
import AuthDialogs from "../Auth/AuthDialogs";
import SearchModal from "../SearchModal";
import "./MobileHeaderTagline.css";

const mobileHeaderPhrases = [
    "Doctor Led",
    "Built on Trust",
    "Zada Pharmacy",
    "Zada Clinics",
    "Zada Aesthetics",
    "Zada Diagnostics",
];

/* ─── NavIcon (Utility Component) ─────────────────────────────────── */
const NavIcon = ({ to, icon, label, badge, onClick }) => {
    const Component = onClick ? "button" : Link;
    return (
        <Component
            to={to}
            aria-label={label}
            onClick={onClick}
            className="flex flex-col items-center gap-0.5 text-gray-700 hover:text-primary transition-colors relative group cursor-pointer"
        >
            <div className="relative p-1.5 rounded-xl group-hover:bg-primary-pale transition-colors">
                {icon}
                {badge > 0 && (
                    <span className="absolute -top-1 -right-1 bg-primary text-white text-xs font-bold rounded-full h-4.5 w-4.5 flex items-center justify-center border-2 border-white">
                        {badge}
                    </span>
                )}
            </div>
            <span className="text-xs font-semibold hidden lg:block">{label}</span>
        </Component>
    );
};

/* ─── Header ───────────────────────────────────────────────────────── */
const Header = ({ checkoutLogin, onFinishCheckoutLogin, onCheckout, profileLogin, onFinishProfileLogin }) => {
    const [isCartOpen, setIsCartOpen] = useState(false);
    const [isWishlistOpen, setIsWishlistOpen] = useState(false);
    const [isOrdersOpen, setIsOrdersOpen] = useState(false);
    const [authMode, setAuthMode] = useState(null);
    const [isMenuOpen, setIsMenuOpen] = useState(false);
    const [isSearchModalOpen, setIsSearchModalOpen] = useState(false);
    const [userDropDownOpen, setUserDropDownOpen] = useState(false);
    const [searchQuery, setSearchQuery] = useState("");
    const [selectedCategory, setSelectedCategory] = useState("all");
    const { data: categoriesData } = useGetAllCategories();
    const { data: menuData } = useGetMenus();
    const { data: homePageData } = useGetHomePage("chrome");
    const [topBarConfig, setTopBarConfig] = useState(null);

    const cartItems = useSelector((state) => state.cart.items || []);
    const { isAuthenticated, user } = useSelector((state) => state.auth);
    const navigate = useNavigate();
    const dispatch = useDispatch();
    const { logoutUser } = useLogoutUser();
    const role = user?.role;

    useEffect(() => {
        if (homePageData?.sections) {
            const bar = homePageData.sections.find(s => s.type === "top_micro_bar" && s.isVisible !== false);
            if (bar) setTopBarConfig(bar.config);
        }
    }, [homePageData]);

    // Global keyboard shortcut (Ctrl+K / Cmd+K) to open search modal
    useEffect(() => {
        const handleKeyDown = (e) => {
            if ((e.ctrlKey || e.metaKey) && e.key === "k") {
                e.preventDefault();
                setIsSearchModalOpen((prev) => !prev);
            }
        };
        window.addEventListener("keydown", handleKeyDown);
        return () => window.removeEventListener("keydown", handleKeyDown);
    }, []);

    const handleSearch = (e) => {
        e.preventDefault();
        const params = new URLSearchParams();
        if (searchQuery?.trim()) params.append("search", searchQuery.trim());
        if (selectedCategory && selectedCategory !== "all") params.append("category", selectedCategory);
        const queryString = params.toString();
        navigate(queryString ? `/products?${queryString}` : "/products");
    };

    const handleSignOut = async () => {
        const response = await logoutUser();
        if (response?.success) {
            dispatch(logout());
            setUserDropDownOpen(false);
            navigate("/");
        }
    };

    const cartCount = cartItems.reduce((acc, item) => acc + (item.quantity || 1), 0);

    return (
        <header className="bg-white z-50 shadow-sm border-b border-gray-100 sticky top-0">

            {/* ── 1. TOP MICRO BAR */}
            {topBarConfig ? (
                <div style={{ backgroundColor: topBarConfig.bgColor, color: topBarConfig.textColor }} className="py-1.5 transition-colors">
                    <div className="site-shell">
                        {topBarConfig.style === "marquee" ? (
                            <div className="marquee-container overflow-hidden w-full flex items-center">
                                <div className="animate-marquee flex items-center gap-8 whitespace-nowrap text-xs font-bold tracking-wide">
                                    <span>{topBarConfig.textLeft}</span>
                                    <span>{topBarConfig.textLeft}</span>
                                    <span>{topBarConfig.textLeft}</span>
                                </div>
                            </div>
                        ) : topBarConfig.style === "centered" ? (
                            <div className="text-center text-xs font-bold tracking-wide">
                                {topBarConfig.textLeft}
                            </div>
                        ) : (
                            <div className="flex items-center justify-between text-xs font-bold">
                                <div className="flex items-center gap-2">
                                    <Clock size={12} className="opacity-80 shrink-0" />
                                    <span>{topBarConfig.textLeft}</span>
                                </div>
                                <div className="hidden sm:flex items-center divide-x divide-white/20">
                                    <span className="flex items-center gap-1.5 pr-4 opacity-90">
                                        <ShieldCheck size={12} />
                                        {topBarConfig.textMiddle}
                                    </span>
                                    <a href={`tel:${topBarConfig.phone?.replace(/\D/g, '')}`} className="flex items-center gap-1.5 pl-4 hover:opacity-100 transition-opacity opacity-90">
                                        <PhoneCall size={11} /> {topBarConfig.phone}
                                    </a>
                                </div>
                            </div>
                        )}
                    </div>
                </div>
            ) : null}

            {/* ── 2. MAIN HEADER BAR */}
            <div className="site-shell py-2.5">
                <div className="flex items-center gap-4 lg:gap-6">

                    {/* Logo */}
                    <Link to="/" className="flex items-center gap-2.5 shrink-0 group">
                        <img
                            src="/assets/images/zada-logo.webp"
                            data-startup-logo
                            width="760"
                            height="700"
                            alt="Zada Pharmacy"
                            className="h-10 sm:h-12 w-auto object-contain transition-transform group-hover:scale-105"
                        />
                    </Link>

                    <div className="mobile-header-tagline flex-1 min-w-0 md:hidden">
                        <span className="sr-only">{mobileHeaderPhrases.join(". ")}.</span>
                        <div className="mobile-header-tagline__window" aria-hidden="true">
                            <div className="mobile-header-tagline__track">
                                {[...mobileHeaderPhrases, mobileHeaderPhrases[0]].map((phrase, index) => (
                                    <span key={index}>{phrase}</span>
                                ))}
                            </div>
                        </div>
                        <div className="mobile-header-tagline__static" aria-hidden="true">
                            <div>Doctor Led</div>
                            <div>Built on Trust</div>
                        </div>
                    </div>

                    {/* Search Bar Trigger */}
                    <div className="hidden md:flex flex-1 max-w-2xl">
                        <button type="button" aria-label="Search products"
                            onClick={() => setIsSearchModalOpen(true)}
                            className="flex w-full h-10.5 bg-gray-50/80 hover:bg-gray-50 border border-gray-200 hover:border-primary/50 focus-within:border-primary focus-within:ring-4 focus-within:ring-primary/10 rounded-xl overflow-hidden transition-all shadow-2xs cursor-pointer group items-center justify-between"
                        >
                            <span className="flex items-center flex-1 px-3.5 gap-2.5">
                                <Search size={16} className="text-gray-400 group-hover:text-primary transition-colors shrink-0" />
                                <span className="text-[13px] text-gray-400 group-hover:text-gray-600 transition-colors">
                                    Search for Medicines & more...
                                </span>
                            </span>
                            <span className="flex items-center gap-2 pr-1.5">
                                <span className="hidden lg:inline-flex text-xs font-bold text-gray-400 bg-white border border-gray-200 px-1.5 py-0.5 rounded shadow-2xs">
                                    Ctrl K
                                </span>
                                <span


                                    className="px-4 py-1.5 bg-primary text-white text-xs font-extrabold uppercase tracking-wider rounded-lg group-hover:bg-primary-dark transition-colors cursor-pointer"
                                >
                                    Search
                                </span>
                            </span>
                        </button>
                    </div>

                    {/* Right Actions */}
                    <div className="hidden md:flex items-center gap-1 ml-auto shrink-0">
                        <div className="hidden xl:block mr-2">
                            <NavIcon to="/upload-prescription" icon={<FileText size={18} />} label="Upload Rx" />
                        </div>
                        <NavIcon onClick={() => setIsWishlistOpen(true)} icon={<Heart size={18} />} label="Wishlist" />
                        <NavIcon onClick={() => setIsOrdersOpen(true)} icon={<Package size={18} />} label="Orders" />
                        <NavIcon onClick={() => setIsCartOpen(true)} icon={<ShoppingCart size={18} />} label="Cart" badge={cartCount} />
                        <div className="w-px h-7 bg-gray-200 mx-2" />

                        {isAuthenticated ? (
                            <div className="relative">
                                <button className="flex items-center gap-2 pl-1.5 pr-2.5 py-1.5 rounded-xl border border-gray-200 hover:border-primary/40 hover:shadow-sm bg-white hover:bg-primary-pale/40 transition-all cursor-pointer group" onClick={() => setUserDropDownOpen(!userDropDownOpen)}>
                                    <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-primary to-primary-dark text-white flex items-center justify-center font-black text-sm shrink-0 shadow-sm">
                                        {user?.name ? user.name.charAt(0).toUpperCase() : <User size={15} />}
                                    </div>
                                    <div className="hidden lg:flex flex-col items-start leading-none">
                                        <span className="text-[10px] text-gray-400 font-medium">Account</span>
                                        <span className="text-[12px] font-bold text-gray-800 max-w-[72px] truncate">{user?.name?.split(" ")[0] || "User"}</span>
                                    </div>
                                    <ChevronDown size={13} className={`text-gray-400 transition-transform duration-200 group-hover:text-primary ${userDropDownOpen ? "rotate-180 text-primary" : ""}`} />
                                </button>
                                {userDropDownOpen && (
                                    <>
                                        <div onClick={() => setUserDropDownOpen(false)} className="fixed inset-0 z-40" />
                                        <div className="absolute top-full right-0 mt-3 w-64 rounded-2xl bg-white shadow-2xl border border-gray-100 overflow-hidden z-50">
                                            {/* Profile Header */}
                                            <div className="bg-gradient-to-br from-primary to-primary-dark px-4 py-4 text-white">
                                                <div className="flex items-center gap-3">
                                                    <div className="w-10 h-10 rounded-xl bg-white/20 backdrop-blur flex items-center justify-center font-black text-lg shrink-0 border border-white/30">
                                                        {user?.name ? user.name.charAt(0).toUpperCase() : <User size={18} />}
                                                    </div>
                                                    <div className="min-w-0">
                                                        <p className="text-[11px] text-white/70 font-medium">Signed in as</p>
                                                        <p className="text-sm font-bold truncate">{user?.name || "User"}</p>
                                                        <p className="text-[10px] text-white/60 truncate mt-0.5">{user?.email || ""}</p>
                                                    </div>
                                                </div>
                                            </div>
                                            {/* Menu Items */}
                                            <div className="p-2">
                                                <Link to="/profile" className="flex gap-3 items-center text-xs font-semibold text-gray-700 hover:text-primary hover:bg-primary-pale px-3 py-2.5 rounded-xl transition-colors group" onClick={() => setUserDropDownOpen(false)}>
                                                    <span className="w-7 h-7 rounded-lg bg-gray-100 group-hover:bg-primary-pale flex items-center justify-center shrink-0 transition-colors"><User size={14} /></span>
                                                    <span>My Profile</span>
                                                </Link>
                                                {dashboardRoles.includes(role) && (
                                                    <Link to="/admin-dashboard" className="flex gap-3 items-center text-xs font-semibold text-gray-700 hover:text-primary hover:bg-primary-pale px-3 py-2.5 rounded-xl transition-colors group" onClick={() => setUserDropDownOpen(false)}>
                                                        <span className="w-7 h-7 rounded-lg bg-gray-100 group-hover:bg-primary-pale flex items-center justify-center shrink-0 transition-colors"><LayoutDashboard size={14} /></span>
                                                        <span>Admin Dashboard</span>
                                                    </Link>
                                                )}
                                            </div>
                                            <div className="border-t border-gray-100 p-2">
                                                <button onClick={handleSignOut} className="w-full flex gap-3 items-center text-xs font-semibold text-red-500 hover:bg-red-50 px-3 py-2.5 rounded-xl transition-colors cursor-pointer group">
                                                    <span className="w-7 h-7 rounded-lg bg-red-50 group-hover:bg-red-100 flex items-center justify-center shrink-0 transition-colors"><LogOut size={14} /></span>
                                                    <span>Sign Out</span>
                                                </button>
                                            </div>
                                        </div>
                                    </>
                                )}
                            </div>
                        ) : (
                            <div className="flex items-center gap-2">
                                <button onClick={() => setAuthMode("login")} className="text-[12px] font-bold text-gray-600 hover:text-primary transition-colors px-2 py-1.5 cursor-pointer">Login</button>
                                <button onClick={() => setAuthMode("register")} className="bg-primary text-white px-4 py-1.5 rounded-lg text-[12px] font-bold hover:bg-primary-dark transition-colors shadow-sm cursor-pointer">Sign Up</button>
                            </div>
                        )}
                    </div>

                    {/* Mobile Hamburger */}
                    <button aria-label="Open navigation menu" className="md:hidden ml-auto p-2 rounded-lg text-gray-600 hover:text-primary hover:bg-primary-pale transition-all" onClick={() => setIsMenuOpen(!isMenuOpen)}>
                        <Menu size={21} />
                    </button>
                </div>
            </div>

            {/* Mobile Search */}
            <div className="md:hidden px-4 pb-2.5">
                <button type="button" aria-label="Search products"
                    onClick={() => setIsSearchModalOpen(true)}
                    className="flex h-9 w-full bg-gray-50 border border-gray-200 rounded-xl overflow-hidden items-center px-3 gap-2 cursor-pointer shadow-2xs"
                >
                    <Search size={14} className="text-gray-400 shrink-0" />
                    <span className="text-xs text-gray-400 flex-1 truncate">Search for Medicines & more...</span>
                    <span className="px-2.5 py-0.5 rounded bg-primary text-white text-xs font-bold">Search</span>
                </button>
            </div>

            <MobileSideBar collections={menuData?.collections} isMenuOpen={isMenuOpen} setIsMenuOpen={setIsMenuOpen} isAuthenticated={isAuthenticated} cartCount={cartCount} onCartClick={() => setIsCartOpen(true)} onWishlistClick={() => setIsWishlistOpen(true)} onOrdersClick={() => setIsOrdersOpen(true)} onRegisterClick={() => setAuthMode("register")} onLoginClick={() => setAuthMode("login")} />

            <DesktopCatalogNav collections={menuData?.collections} menus={menuData?.menus} categories={categoriesData?.categories} />

            <CartDrawer
                isOpen={isCartOpen}
                onClose={() => setIsCartOpen(false)}
                onCheckout={() => {
                    if (isAuthenticated) setIsCartOpen(false);
                    onCheckout();
                }}
            />
            <WishlistDrawer isOpen={isWishlistOpen} onClose={() => setIsWishlistOpen(false)} />
            <OrdersDrawer isOpen={isOrdersOpen} onClose={() => setIsOrdersOpen(false)} />

            <SearchModal
                isOpen={isSearchModalOpen}
                onClose={() => setIsSearchModalOpen(false)}
            />

            {checkoutLogin ? (
                <AuthDialogs
                    key={location.key}
                    initialMode="login"
                    checkout
                    onClose={() => onFinishCheckoutLogin(false)}
                    onSuccess={() => {
                        setIsCartOpen(false);
                        onFinishCheckoutLogin(true);
                    }}
                />
            ) : profileLogin ? (
                <AuthDialogs
                    key="profile-login"
                    initialMode="login"
                    onClose={() => onFinishProfileLogin(false)}
                    onSuccess={() => onFinishProfileLogin(true)}
                />
            ) : authMode && (
                <AuthDialogs initialMode={authMode} onClose={() => setAuthMode(null)} />
            )}
        </header>
    );
};

export default Header;
