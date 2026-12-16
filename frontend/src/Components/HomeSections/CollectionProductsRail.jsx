import { useCollectionRail } from "../../api/hooks/collection.api";
import SelectedProductsRail from "./SelectedProductsRail";

export default function CollectionProductsRail({ config }) {
    const { data } = useCollectionRail(config.collectionId);
    const rail = data?.rail;
    if (!rail?.productIds.length) return null;

    return <SelectedProductsRail productIds={rail.productIds} config={{
        ...config,
        title: config.title || rail.title,
        ctaText: config.ctaText || "View All",
        ctaLink: "/collections/" + rail.slug,
    }} />;
}
