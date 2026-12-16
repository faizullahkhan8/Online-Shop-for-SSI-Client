import { medicineImportSuffix } from "../utils/productSlug.js";
import { planImportedProductSlugCleanup } from "./importedProductSlugCleanup.js";

export function planMedicineSlugCleanup(products) {
    return planImportedProductSlugCleanup(products, medicineImportSuffix);
}
