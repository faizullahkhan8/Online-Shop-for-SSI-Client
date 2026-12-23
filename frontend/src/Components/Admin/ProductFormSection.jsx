export const productSectionStyle = "min-w-0 space-y-4 rounded-2xl border border-gray-200 bg-white p-4 shadow-sm sm:p-6";

export default function ProductFormSection({ id, title, children }) {
    return <section id={id} aria-labelledby={id + "-heading"} className={"scroll-mt-4 " + productSectionStyle}>
        <h2 id={id + "-heading"} className="text-lg font-semibold text-gray-900">{title}</h2>
        {children}
    </section>;
}
