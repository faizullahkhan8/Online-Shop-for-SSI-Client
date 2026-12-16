import { Link } from "react-router-dom";
import { ArrowRight } from "lucide-react";
import { getSizedImage, handleImageError } from "../../utils/imageHelper";

function bannerDestination(value) {
    if (!value || /[\\\p{Cc}]/u.test(value)) return null;
    if (value.startsWith("/") && !value.startsWith("//")) return { path: value };
    try {
        const url = new URL(value);
        if (["https:", "http:"].includes(url.protocol) && !url.username && !url.password) return { url: url.href };
    } catch {
        return null;
    }
    return null;
}

function BannerLink({ destination, children, ...props }) {
    return destination.path
        ? <Link to={destination.path} {...props}>{children}</Link>
        : <a href={destination.url} {...props}>{children}</a>;
}

function onBannerImageError(event) {
    const image = event.currentTarget;
    if (image.dataset.fallback) return;
    image.dataset.fallback = "true";
    image.removeAttribute("srcset");
    handleImageError(event, "banner");
}

const SingleMidBanner = ({ config = {} }) => {
    const badge = config.badge?.trim();
    const title = config.title?.trim();
    const description = config.desc?.trim();
    const ctaText = config.ctaText?.trim();
    const link = config.ctaLink?.trim();
    const destination = bannerDestination(link);
    const image = config.image && getSizedImage(config.image, "banner", [480, 768, 1200, 1440, 1920],
        "(min-width: 1400px) 1336px, 100vw");
    const imageOnly = !badge && !title && !description && !ctaText;

    if (imageOnly) {
        if (!image) return null;
        const artwork = <img key={image.src} {...image} alt={destination ? "" : "Promotional banner"}
            onError={onBannerImageError}
            className="block h-auto w-full rounded-3xl" loading="lazy" decoding="async" />;
        return (
            <section className="site-shell mt-6">
                {destination
                    ? <BannerLink destination={destination} aria-label="Open banner destination" className="block rounded-3xl">{artwork}</BannerLink>
                    : artwork}
            </section>
        );
    }

    const action = ctaText && (destination || (!link ? { path: "/products" } : null));
    return (
        <section className="site-shell mt-6">
            <div className="relative rounded-3xl text-white overflow-hidden p-8 sm:p-12 md:p-16 group hover:shadow-xl hover:-translate-y-1 transition-all duration-300 min-h-[300px] sm:min-h-[360px] flex items-center"
                style={{ background: `linear-gradient(to right, ${config.bgFrom || '#1e4d28'}, ${config.bgTo || '#4d8d3a'})` }}>

                {/* Background Shapes */}
                <div className="absolute right-0 bottom-0 w-64 h-64 rounded-full bg-white/10 -mr-16 -mb-16 blur-2xl transition-transform duration-500 group-hover:scale-125" />

                {/* Banner Image (if provided) */}
                {image && (
                    <>
                        <img
                            {...image}
                            key={image.src}
                            alt=""
                            loading="lazy"
                            decoding="async"
                            onError={onBannerImageError}
                            className="absolute inset-0 w-full h-full object-cover transition-transform duration-700 group-hover:scale-105"
                        />
                        {/* Gradient overlay for text readability */}
                        <div className="absolute inset-0 bg-gradient-to-r from-black/80 via-black/40 to-black/10 transition-colors duration-500" />
                    </>
                )}

                <div className="relative z-10 w-full sm:w-1/2 md:w-2/3 max-w-2xl">
                    {badge && <span className="inline-block text-xs font-black uppercase tracking-[0.15em] bg-white/15 border border-white/20 px-4 py-1.5 rounded-full mb-6 shadow-sm"
                        style={{ color: config.badgeColor || '#fff' }}>
                        {badge}
                    </span>}
                    {title && <h3 className="mb-4 whitespace-pre-line text-3xl font-black leading-tight sm:text-4xl md:text-5xl">{title}</h3>}
                    {description && <p className="text-base sm:text-lg font-bold text-white/80 leading-relaxed mb-8 max-w-xl">{description}</p>}
                    {action && <BannerLink destination={action} className="inline-flex items-center gap-2 text-sm font-black uppercase tracking-widest text-white group-hover:gap-3 transition-all">
                        {ctaText} <ArrowRight size={16} strokeWidth={3} aria-hidden="true" />
                    </BannerLink>}
                </div>
            </div>
        </section>
    );
};

export default SingleMidBanner;
