export const staffAreas = {
    pharmacist: { path: "prescriptions", label: "Prescriptions" },
    support: { path: "contact-enquiries", label: "Contact Enquiries" },
    inventory: { path: "products", label: "Inventory" },
    finance: { path: "orders", label: "Orders and Payments" },
};

export const dashboardRoles = ["admin", ...Object.keys(staffAreas)];
export const roleLabels = {
    user: "Customer", admin: "Administrator", pharmacist: "Pharmacist",
    support: "Support", inventory: "Inventory", finance: "Finance",
};
