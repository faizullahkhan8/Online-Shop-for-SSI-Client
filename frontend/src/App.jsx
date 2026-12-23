import { lazy, Suspense } from "react";
import { Routes, Route, Navigate, Outlet, useSearchParams } from "react-router-dom";
import { useSelector } from "react-redux";
import { dashboardRoles, staffAreas } from "./utils/staffAccess";
import { ToastContainer } from "react-toastify";
import "react-toastify/dist/ReactToastify.css";

import RouteLoading from "./Components/UI/PageLoading";
import ScrollToTop from "./Components/ScrollToTop";
const AboutPage = lazy(() => import("./Pages/AboutUsPage"));
const AdminLayout = lazy(() => import("./Layout/AdminLayout.jsx"));

const BaseLayout = lazy(() => import("./Layout/BaseLayout"));
const HomePage = lazy(() => import("./Pages/HomePage"));
const ProductListPage = lazy(() => import("./Pages/ProductListPage"));
const CollectionPage = lazy(() => import("./Pages/CollectionPage.jsx"));
const CollectionsPage = lazy(() => import("./Pages/Admin/CollectionsPage.jsx").then(module => ({ default: module.CollectionsPage })));
const CollectionEditorPage = lazy(() => import("./Pages/Admin/CollectionsPage.jsx").then(module => ({ default: module.CollectionEditorPage })));
const CategoryListPage = lazy(() => import("./Pages/CategoryListPage.jsx"));
const CategoryPage = lazy(() => import("./Pages/CategoryPage.jsx"));
const ProductDetailPage = lazy(() => import("./Pages/ProductDetailPage"));
const CartPage = lazy(() => import("./Pages/CartPage"));
const WishlistPage = lazy(() => import("./Pages/WishlistPage"));
const CheckoutPage = lazy(() => import("./Pages/CheckoutPage"));
const OrdersPage = lazy(() => import("./Pages/OrdersPage"));
const OrderSuccessPage = lazy(() => import("./Pages/OrderSuccessPage"));
const ProfilePage = lazy(() => import("./Pages/ProfilePage"));
const ProtectedRoute = lazy(() => import("./Components/Auth/ProtectedRoute"));
const ContactUsPage = lazy(() => import("./Pages/ContactUsPage"));
const PromotionsPage = lazy(() => import("./Pages/PromotionsPage.jsx"));
const UploadPrescription = lazy(() => import("./Pages/UploadPrescription"));
const StaffTreePage = lazy(() => import("./Pages/StaffTreePage"));
const NotFoundPage = lazy(() => import("./Pages/NotFoundPage"));

// Admin Pages
const DashboardPage = lazy(() => import("./Pages/Admin/DashboardPage"));
const ProductsListPage = lazy(() => import("./Pages/Admin/ProductsListPage"));
const AddProductPage = lazy(() => import("./Pages/Admin/AddProductPage"));
const CreateProductPage = lazy(() => import("./Pages/Admin/CreateProductPage"));

function AddProductEntry() {
    const [params] = useSearchParams();
    return params.has("product") || params.get("isEditing") === "true" ? <AddProductPage /> : <CreateProductPage />;
}
const SettingsPage = lazy(() => import("./Pages/Admin/SettingsPage"));
const CategoriesListPage = lazy(() => import("./Pages/Admin/CategoriesListPage"));
const VendorsListPage = lazy(() => import("./Pages/Admin/VendorsListPage"));
const OrdersListPage = lazy(() => import("./Pages/Admin/OrdersListPage"));
const OrderReturnsPage = lazy(() => import("./Pages/Admin/OrderReturnsPage"));
const OrderDetailsPage = lazy(() => import("./Pages/Admin/OrderDetailsPage"));
const FinanceOrderPage = lazy(() => import("./Pages/Admin/FinanceOrderPage"));
const AddOrderPage = lazy(() => import("./Pages/Admin/AddOrderPage"));
const UsersListPage = lazy(() => import("./Pages/Admin/UsersListPage"));
const AddUserPage = lazy(() => import("./Pages/Admin/AddUserPage"));
const AdminPromotionsPage = lazy(() => import("./Pages/Admin/PromotionsPage"));
const PromotionBuilderPage = lazy(() => import("./Pages/Admin/PromotionBuilderPage"));
const PrescriptionsListPage = lazy(() => import("./Pages/Admin/PrescriptionsList"));
const ContactEnquiriesPage = lazy(() => import("./Pages/Admin/ContactEnquiriesPage"));
const MenuBuilderPage = lazy(() => import("./Pages/Admin/MenuBuilderPage"));
const HomePageBuilderPage = lazy(() => import("./Pages/Admin/HomePageBuilderPage"));
const StaffTreeBuilderPage = lazy(() => import("./Pages/Admin/StaffTreeBuilderPage"));
const NotificationOutboxPage = lazy(() => import("./Pages/Admin/NotificationOutboxPage"));

const DashboardStart = () => {
    const role = useSelector(state => state.auth.user?.role);
    const area = staffAreas[role];
    return area ? <Navigate to={area.path} replace /> : <DashboardPage />;
};

const StaffOrderDetails = () => {
    const role = useSelector(state => state.auth.user?.role);
    return role === "finance" ? <FinanceOrderPage /> : <OrderDetailsPage />;
};

const App = () => {
    return (
        <>
            <ScrollToTop />
            <ToastContainer
                position="top-right"
                autoClose={3000}
                pauseOnHover={false}
                closeOnClick={true}
            />
            <Suspense fallback={<RouteLoading />}>
                <Routes>
                    <Route path="/" element={<BaseLayout />}>
                        <Route index element={<HomePage />} />
                        <Route path="products" element={<ProductListPage />} />
                        <Route path="collections/:slug" element={<CollectionPage />} />
                        <Route path="categories" element={<CategoryListPage />} />
                        <Route path="categories/:slug" element={<CategoryPage />} />
                        <Route path="contact-us" element={<ContactUsPage />} />
                        <Route path="about-us" element={<AboutPage />} />
                        <Route path="our-staff" element={<StaffTreePage />} />
                        <Route path="our-team" element={<Navigate to="/our-staff" replace />} />
                        <Route path="promotions" element={<PromotionsPage />} />
                        <Route path="upload-prescription" element={<UploadPrescription />} />
                        <Route
                            path="product/:id"
                            element={<ProductDetailPage />}
                        />
                        <Route path="cart" element={<CartPage />} />
                        <Route
                            path="checkout"
                            element={
                                <ProtectedRoute
                                    roles={["user", "admin"]}
                                    guestFallback={<Navigate to="/cart" state={{ checkoutLogin: true }} replace />}
                                >
                                    <CheckoutPage />
                                </ProtectedRoute>
                            }
                        />
                        <Route
                            path="wishlist"
                            element={
                                <ProtectedRoute roles={["user", "admin"]}>
                                    <WishlistPage />
                                </ProtectedRoute>
                            }
                        />
                        <Route
                            path="profile"
                            element={
                                <ProtectedRoute roles={["user", "admin"]}>
                                    <ProfilePage />
                                </ProtectedRoute>
                            }
                        />
                        <Route
                            path="orders"
                            element={
                                <ProtectedRoute roles={["user", "admin"]}>
                                    <OrdersPage />
                                </ProtectedRoute>
                            }
                        />
                        <Route
                            path="orders/success"
                            element={
                                <ProtectedRoute roles={["user", "admin"]}>
                                    <OrderSuccessPage />
                                </ProtectedRoute>
                            }
                        />
                        <Route path="order-details/:orderId" element={<ProtectedRoute roles={["user", "admin"]}><OrderSuccessPage /></ProtectedRoute>} />

                        <Route
                            path="messages"
                            element={
                                <ProtectedRoute roles={["user", "admin"]}>
                                    <div className="p-8 text-center text-gray-500">
                                        Messages Page Placeholder
                                    </div>
                                </ProtectedRoute>
                            }
                        />
                        <Route path="*" element={<NotFoundPage />} />
                    </Route>

                    {/* Admin Routes */}
                    <Route
                        path="/admin-dashboard"
                        element={
                            <ProtectedRoute roles={dashboardRoles}>
                                <AdminLayout />
                            </ProtectedRoute>
                        }
                    >
                        <Route index element={<DashboardStart />} />
                        <Route element={<ProtectedRoute roles={["admin", "inventory"]} deniedPath="/admin-dashboard"><Outlet /></ProtectedRoute>}>
                            <Route path="products" element={<ProductsListPage />} />
                        </Route>
                        <Route element={<ProtectedRoute roles={["admin", "finance"]} deniedPath="/admin-dashboard"><Outlet /></ProtectedRoute>}>
                            <Route path="orders" element={<OrdersListPage />} />
                            <Route path="orders/:id" element={<StaffOrderDetails />} />
                        </Route>
                        <Route element={<ProtectedRoute roles={["admin", "pharmacist"]} deniedPath="/admin-dashboard"><Outlet /></ProtectedRoute>}>
                            <Route path="prescriptions" element={<PrescriptionsListPage />} />
                        </Route>
                        <Route element={<ProtectedRoute roles={["admin", "support"]} deniedPath="/admin-dashboard"><Outlet /></ProtectedRoute>}>
                            <Route path="contact-enquiries" element={<ContactEnquiriesPage />} />
                        </Route>
                        <Route element={<ProtectedRoute roles={["admin"]} deniedPath="/admin-dashboard"><Outlet /></ProtectedRoute>}>
                            <Route path="products/collections" element={<CollectionsPage />} />
                            <Route path="products/collections/new" element={<CollectionEditorPage />} />
                            <Route path="products/collections/:id" element={<CollectionEditorPage />} />
                            <Route path="products/add" element={<AddProductEntry />} />
                            <Route path="products/:id/edit" element={<AddProductPage />} />
                            <Route path="settings" element={<SettingsPage />} />
                            <Route path="settings/tax-shipping" element={<Navigate to="/admin-dashboard/settings" replace />} />
                            <Route path="categories" element={<CategoriesListPage />} />
                            <Route path="vendors" element={<VendorsListPage />} />
                            <Route path="orders/add" element={<AddOrderPage />} />
                            <Route path="returns" element={<OrderReturnsPage />} />
                            <Route path="users" element={<UsersListPage />} />
                            <Route path="users/add" element={<AddUserPage />} />
                            <Route path="promotions" element={<AdminPromotionsPage />} />
                            <Route path="promotions/create" element={<PromotionBuilderPage />} />
                            <Route path="menu-builder" element={<MenuBuilderPage />} />
                            <Route path="homepage-builder" element={<HomePageBuilderPage />} />
                            <Route path="staff-tree" element={<StaffTreeBuilderPage />} />
                            <Route path="notifications" element={<NotificationOutboxPage />} />
                            <Route path="sms-templates" element={<Navigate to="/admin-dashboard/settings?tab=templates&channel=sms" replace />} />
                        </Route>
                    </Route>
                </Routes>
            </Suspense>
        </>
    );
};

export default App;
