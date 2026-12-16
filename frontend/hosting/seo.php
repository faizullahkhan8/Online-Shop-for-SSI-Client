<?php
declare(strict_types=1);

// Serves crawlable HTML for the existing React storefront without changing its assets.
const SITE_URL = 'https://zadapharmacy.com';
const API_URL = 'https://api.zadapharmacy.com/api/products/seo-links?page=1&limit=500';
const SEO_CATEGORIES = [
    '6a85f22315074e624b950042' => ['Medicines', 'Medicines | Zada Pharmacy Islamabad', 'Browse medicines at Zada Pharmacy in G-8 Markaz, Islamabad. Check product details, prices, prescription requirements and current availability.', 'Medicines at Zada Pharmacy', 'Explore medicines listed in the current Zada Pharmacy catalogue. Read each product page for pack information, price, availability and any prescription requirement.'],
    '6a85f22315074e624b950044' => ['Personal Care', 'Personal Care Products | Zada Pharmacy Islamabad', 'Browse personal care products at Zada Pharmacy, including skincare, hair care and grooming essentials. Check current price and availability.', 'Personal Care Products', 'Explore skincare, hair care and other personal care products listed by Zada Pharmacy in Islamabad.'],
    '6a85f22315074e624b950045' => ['Baby & Mother Care', 'Baby & Mother Care | Zada Pharmacy Islamabad', 'Browse baby and mother care products at Zada Pharmacy in Islamabad. Check each item for current price and availability.', 'Baby & Mother Care', 'Explore the baby and mother care items currently listed in the Zada Pharmacy catalogue.'],
    '6a85f22315074e624b950047' => ['Medical Devices', 'Medical Devices | Zada Pharmacy Islamabad', 'Browse blood pressure monitors, glucose meters, thermometers and other medical devices listed at Zada Pharmacy. Check availability before ordering.', 'Medical Devices & Appliances', 'Explore medical devices and home health equipment listed in the Zada Pharmacy catalogue. Availability can change; check each product page.'],
    '6af565c79503aefd89f3da59' => ['Food & Pantry', 'Food & Pantry Essentials | Zada Pharmacy Islamabad', 'Browse pantry essentials, biscuits, drinks, baby food and more at Zada Pharmacy in Islamabad. Check current price and availability.', 'Food & Pantry Essentials', 'Explore food, drinks and pantry products listed in the current Zada Pharmacy catalogue.'],
];

function esc(string $value): string {
    return htmlspecialchars($value, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');
}

function clean_text(mixed $value): string {
    $text = html_entity_decode(strip_tags((string) $value), ENT_QUOTES | ENT_HTML5, 'UTF-8');
    return trim((string) preg_replace('/\s+/u', ' ', $text));
}

function catalog_page_url(int $page): string {
    return '/products' . ($page > 1 ? '?page=' . $page : '');
}

function catalog(): array {
    $cache = sys_get_temp_dir() . '/zada-seo-slugs-clean-' . hash('sha256', __DIR__) . '.json';
    if (is_file($cache) && time() - (int) filemtime($cache) < 300) {
        $data = json_decode((string) file_get_contents($cache), true);
        if (is_array($data)) return $data;
    }
    $all = [];
    $page = 1;
    do {
        $url = str_replace('page=1', 'page=' . $page, API_URL);
        $ch = curl_init($url);
        curl_setopt_array($ch, [
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_CONNECTTIMEOUT => 2,
            CURLOPT_TIMEOUT => 5,
            CURLOPT_FOLLOWLOCATION => false,
        ]);
        $body = curl_exec($ch);
        $status = curl_getinfo($ch, CURLINFO_HTTP_CODE);
        $data = $status === 200 && is_string($body) ? json_decode($body, true) : null;
        if (!is_array($data) || !isset($data['products']) || !is_array($data['products'])) break;
        foreach ($data['products'] as $product) {
            if (is_array($product) && ($product['isArchived'] ?? false) !== true) $all[] = $product;
        }
        $totalPages = min(100, (int) ($data['totalPages'] ?? 1));
        ++$page;
    } while ($page <= $totalPages);
    if ($all !== [] && isset($totalPages) && $page > $totalPages) {
        file_put_contents($cache, json_encode($all, JSON_UNESCAPED_UNICODE), LOCK_EX);
        return $all;
    }
    if (is_file($cache)) {
        $data = json_decode((string) file_get_contents($cache), true);
        if (is_array($data)) return $data;
    }
    $fallback = json_decode((string) file_get_contents(__DIR__ . '/seo-catalog.json'), true);
    return is_array($fallback) ? $fallback : [];
}

function priority_category_links(): string {
    $links = [];
    foreach (category_seo_entries() as $category) {
        if (!empty($category['parentId'])) continue;
        $links[] = '<li><a href="' . esc(catalog_category_path($category)) . '">' . esc(catalog_category_title($category['name'])) . '</a></li>';
    }
    if ($links === []) return '<p><a href="/categories">Browse all categories</a></p>';
    return '<h2>Shop by category</h2><ul>' . implode('', $links) . '</ul>';
}

function sitemap(): never {
    header('Content-Type: application/xml; charset=UTF-8');
    header('Cache-Control: public, max-age=300');
    $urls = [SITE_URL . '/', SITE_URL . '/products', SITE_URL . '/categories', SITE_URL . '/about-us', SITE_URL . '/contact-us'];
    foreach (category_seo_entries() as $category) $urls[] = SITE_URL . catalog_category_path($category);
    echo '<?xml version="1.0" encoding="UTF-8"?>' . "\n";
    echo '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">' . "\n";
    foreach (collection_sitemap_paths() as $path) $urls[] = SITE_URL . $path;
    foreach ($urls as $url) echo '  <url><loc>' . esc($url) . '</loc></url>' . "\n";
    foreach (catalog() as $product) {
        $id = (string) ($product['_id'] ?? '');
        if (!preg_match('/^[0-9a-f]{24}$/i', $id)) continue;
        $slug = product_slug_value($product['slug'] ?? null);
        if ($slug === '') continue;
        echo '  <url><loc>' . esc(SITE_URL . storefront_product_path($product)) . '</loc>';
        $updated = strtotime((string) ($product['updatedAt'] ?? ''));
        if ($updated && $updated <= time()) echo '<lastmod>' . gmdate('Y-m-d', $updated) . '</lastmod>';
        echo '</url>' . "\n";
    }
    echo '</urlset>';
    exit;
}

$page = (string) ($_GET['page'] ?? 'home');
require_once __DIR__ . '/collectionSeo.php';
require_once __DIR__ . '/productSeo.php';
require_once __DIR__ . '/categorySeo.php';
if ($page === 'sitemap') sitemap();
if ($page === 'products') legacy_category_redirect('category');
if ($page === 'categories') legacy_category_redirect('parent');

$template = file_get_contents(__DIR__ . '/index.html');
if ($template === false) { http_response_code(503); exit('Storefront unavailable'); }

if ($page === 'collection') {
    $slug = $_GET['slug'] ?? '';
    render_collection_shell($template, is_string($slug) ? $slug : '');
}

if ($page === 'utility') {
    header('X-Robots-Tag: noindex');
    header('Content-Type: text/html; charset=UTF-8');
    header('Cache-Control: no-store');
    echo $template;
    exit;
}

$pages = [
    'home' => ['/', 'Zada Pharmacy G-8 Markaz Islamabad | Medicines & Wellness', 'Browse medicines, personal care, baby care and wellness products at Zada Pharmacy in G-8 Markaz, Islamabad.', 'Zada Pharmacy in G-8 Markaz, Islamabad', 'Browse the current online catalogue of medicines, personal care, baby care and wellness products. Check individual product pages for current price and availability.'],
    'categories' => ['/categories', 'All Categories | Zada Pharmacy Islamabad', 'Browse Zada Pharmacy categories for medicines, personal care, baby care, wellness and everyday essentials.', 'All categories', 'Browse the Zada Pharmacy catalogue by category.'],
    'products' => ['/products', 'Shop Products | Zada Pharmacy Islamabad', 'Browse the current Zada Pharmacy online catalogue of medicines, baby care, personal care and wellness products.', 'Shop Zada Pharmacy products', 'Explore the current online catalogue. Select a product for its pack information, price and availability.'],
    'about-us' => ['/about-us', 'About Zada Pharmacy | G-8 Markaz Islamabad', 'Learn about Zada Pharmacy in G-8 Markaz, Islamabad and browse its current online product catalogue.', 'About Zada Pharmacy', 'Zada Pharmacy is located at Zada Plaza near Tandoori Restaurant, G-8 Markaz, Islamabad. Browse the current online catalogue or contact the pharmacy with a product or order question.'],
    'contact-us' => ['/contact-us', 'Contact Zada Pharmacy | G-8 Markaz Islamabad', 'Find Zada Pharmacy at Zada Plaza, G-8 Markaz Islamabad. Call 0320 6282 666 or email contact@zadapharmacy.com.', 'Contact Zada Pharmacy', 'Visit Zada Plaza near Tandoori Restaurant, G-8 Markaz, Islamabad. Call 0320 6282 666 or email contact@zadapharmacy.com for product and order questions.'],
    'our-staff' => ['/our-staff', 'Our Staff | Zada Pharmacy', 'Meet the people behind Zada Pharmacy and explore our team profiles.', 'Meet the Zada Pharmacy team', 'Get to know the people behind Zada Pharmacy.'],
    'promotions' => ['/promotions', 'Current Offers & Promotions | Zada Pharmacy', 'Browse current deals and limited-time offers from Zada Pharmacy.', 'Zada Pharmacy offers', 'Explore current promotions and available offers.'],
];

$product = null;
$categoryData = null;
if ($page === 'product') {
    $reference = $_GET['ref'] ?? $_GET['id'] ?? '';
    $product = storefront_product(is_string($reference) ? $reference : '');
    $id = (string) $product['_id'];
    $name = clean_text($product['name'] ?? 'Product');
    $description = clean_text(($product['metaDescription'] ?? '') ?: ($product['shortDescription'] ?? '') ?: ($product['description'] ?? ''));
    if ($description === '') $description = 'View ' . $name . ' at Zada Pharmacy.';
    $activeVariants = array_values(array_filter($product['variants'] ?? [], static fn ($v) => is_array($v) && ($v['active'] ?? true) !== false));
    $variantPrices = array_unique(array_map(static fn ($v) => (string) ($v['price'] ?? ''), $activeVariants));
    if (count($variantPrices) > 1 && preg_match('/(?:Rs\.?|PKR)\s*[\d,]+/iu', $description)) {
        $description = clean_text($product['description'] ?? $product['shortDescription'] ?? '');
    }
    $title = clean_text(($product['seoTitle'] ?? '') ?: $name);
    if (stripos($title, 'Zada Pharmacy') === false) $title .= ' | Zada Pharmacy';
    $image = (string) ($product['images'][0]['url'] ?? '');
    $canonical = SITE_URL . storefront_product_path($product);
    $heading = $name;
    $summary = $description;
} elseif ($page === 'category') {
    $reference = $_GET['ref'] ?? '';
    $categoryData = storefront_category(is_string($reference) ? $reference : '');
    $category = $categoryData['category'];
    $name = catalog_category_title($category['name']);
    [$label, $title, $description, $heading, $summary] = SEO_CATEGORIES[(string) $category['_id']] ??
        [$name, $name . ' | Zada Pharmacy', 'Shop ' . $name . ' at Zada Pharmacy.', $name, 'Browse ' . $name . ' at Zada Pharmacy.'];
    $canonical = SITE_URL . $categoryData['canonicalPath'];
    $image = '';
} elseif (isset($pages[$page])) {
    [$path, $title, $description, $heading, $summary] = $pages[$page];
    $canonical = SITE_URL . $path;
    $image = '';
} else {
    http_response_code(404);
    exit('Not found');
}

$catalogLinks = $categoryData ? storefront_category_links($categoryData) : '';
if ($page === 'products') {
    parse_str((string) parse_url($_SERVER['REQUEST_URI'] ?? '/products', PHP_URL_QUERY), $query);
    $filters = ['search', 'category', 'brand', 'vendor', 'minPrice', 'maxPrice', 'availability', 'onSale', 'minRating', 'sort', 'collection'];
    if (array_intersect($filters, array_keys($query)) === []) {
        $products = catalog();
        $perPage = 12;
        $totalPages = max(1, (int) ceil(count($products) / $perPage));
        $requestedPage = filter_var($query['page'] ?? 1, FILTER_VALIDATE_INT, ['options' => ['min_range' => 1, 'max_range' => $totalPages]]);
        $catalogPage = $requestedPage === false ? 1 : $requestedPage;
        $canonical = SITE_URL . catalog_page_url($catalogPage);
        $links = [];
        foreach (array_slice($products, ($catalogPage - 1) * $perPage, $perPage) as $entry) {
            $id = (string) ($entry['_id'] ?? '');
            $name = clean_text($entry['name'] ?? '');
            if (!preg_match('/^[a-f0-9]{24}$/i', $id) || $name === '') continue;
            $links[] = '<li><a href="' . esc(storefront_product_path($entry)) . '">' . esc($name) . '</a></li>';
        }
        if ($links !== []) $catalogLinks .= '<ul>' . implode('', $links) . '</ul>';
        if ($catalogPage > 1) $catalogLinks .= '<p><a href="' . esc(catalog_page_url($catalogPage - 1)) . '">Previous page</a></p>';
        if ($catalogPage < $totalPages) $catalogLinks .= '<p><a href="' . esc(catalog_page_url($catalogPage + 1)) . '">Next page</a></p>';
    } else {
        header('X-Robots-Tag: noindex');
        $catalogLinks = '<p><a href="/products">Browse all products</a></p>';
    }
}
$template = preg_replace('~<title>.*?</title>~s', '<title>' . esc($title) . '</title>', $template, 1);
$template = preg_replace('~<meta name="description"[^>]*>~i', '<meta name="description" content="' . esc($description) . '">', $template, 1);
$head = '<link rel="canonical" href="' . esc($canonical) . '">' . "\n";
$head .= '<meta property="og:site_name" content="Zada Pharmacy">' . "\n";
if ($page === 'home') {
    $website = ['@context' => 'https://schema.org', '@type' => 'WebSite', 'name' => 'Zada Pharmacy', 'url' => SITE_URL . '/'];
    $head .= '<script type="application/ld+json">' . json_encode($website, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_HEX_TAG | JSON_HEX_AMP) . '</script>' . "\n";
}
$head .= '<meta property="og:type" content="' . ($product ? 'product' : 'website') . '">' . "\n";
$head .= '<meta property="og:title" content="' . esc($title) . '">' . "\n";
$head .= '<meta property="og:description" content="' . esc($description) . '">' . "\n";
$head .= '<meta property="og:url" content="' . esc($canonical) . '">' . "\n";
if ($image !== '' && str_starts_with($image, 'https://')) $head .= '<meta property="og:image" content="' . esc($image) . '">' . "\n";
if ($product) {
    $schema = ['@context' => 'https://schema.org', '@type' => 'Product', 'name' => $heading, 'description' => $description, 'url' => $canonical];
    if ($image !== '' && str_starts_with($image, 'https://')) $schema['image'] = [$image];
    if (!empty($product['brand'])) $schema['brand'] = ['@type' => 'Brand', 'name' => clean_text($product['brand'])];
    // Match the price and stock shown when the product page first opens.
    $variants = array_values(array_filter($product['variants'] ?? [], static fn ($v) => is_array($v) && ($v['active'] ?? true) !== false));
    $selected = $variants[0] ?? null;
    $rawPrice = $selected['price'] ?? $product['effectivePrice'] ?? $product['price'] ?? null;
    if (is_numeric($rawPrice) && (float) $rawPrice >= 0) {
        $price = (float) $rawPrice;
        if ($selected && is_array($product['promotion'] ?? null)) {
            $promotion = $product['promotion'];
            $discount = (float) ($promotion['discountValue'] ?? 0);
            if (($promotion['discountType'] ?? '') === 'PERCENTAGE') $price = max(0, $price * (1 - $discount / 100));
            if (($promotion['discountType'] ?? '') === 'FIXED_AMOUNT') $price = max(0, $price - $discount);
        }
        $variantStock = array_sum(array_map(static fn ($v) => (float) ($v['stock'] ?? 0), $variants));
        $usesSharedStock = $selected && $variantStock === 0.0 && (float) ($product['stock'] ?? 0) > 0;
        $stock = $selected && !$usesSharedStock ? $selected['stock'] ?? 0 : $product['availableStock'] ?? $product['stock'] ?? 0;
        $schema['offers'] = [
            '@type' => 'Offer',
            'url' => $canonical,
            'priceCurrency' => 'PKR',
            'price' => round($price, 2),
            'availability' => (float) $stock > 0 ? 'https://schema.org/InStock' : 'https://schema.org/OutOfStock',
        ];
        $head .= '<script type="application/ld+json">' . json_encode($schema, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_HEX_TAG | JSON_HEX_AMP) . '</script>' . "\n";
    }
}
$template = str_replace('</head>', $head . '</head>', $template);
$preview = '<main style="max-width:1000px;margin:3rem auto;padding:1rem;font:16px system-ui,sans-serif;color:#183a29">';
if ($product && $image !== '' && str_starts_with($image, 'https://')) $preview .= '<img src="' . esc($image) . '" alt="' . esc($heading) . '" style="max-width:220px;max-height:220px;object-fit:contain">';
$preview .= '<h1>' . esc($heading) . '</h1><p>' . esc($summary) . '</p>';
if ($product) {
    $details = clean_text($product['description'] ?? '');
    if ($details !== '' && $details !== $summary) $preview .= '<h2>Product details</h2><p>' . esc($details) . '</p>';
    foreach (array_slice($product['details'] ?? [], 0, 8) as $detail) {
        if (!is_array($detail)) continue;
        $sectionTitle = clean_text($detail['title'] ?? '');
        $sectionBody = clean_text($detail['contentHTML'] ?? $detail['content'] ?? '');
        if ($sectionTitle === '' || $sectionBody === '') continue;
        $preview .= '<h2>' . esc($sectionTitle) . '</h2><p>' . esc($sectionBody) . '</p>';
    }
    $preview .= '<p>Check the product page for current price, stock, pack details and applicable prescription requirements.</p>';
    $preview .= '<p><a href="/products">Browse all products</a> or <a href="/contact-us">contact Zada Pharmacy</a>.</p>';
} elseif ($page === 'home') {
    $preview .= '<p>Zada Pharmacy is at Zada Plaza near Tandoori Restaurant, G-8 Markaz, Islamabad. For product and order questions, call <a href="tel:03206282666">0320 6282 666</a> or email <a href="mailto:contact@zadapharmacy.com">contact@zadapharmacy.com</a>.</p>';
    $preview .= '<p><a href="/products">Browse products</a> · <a href="/categories">View all categories</a> · <a href="/about-us">About the pharmacy</a> · <a href="/contact-us">Contact details</a></p>';
    $preview .= priority_category_links();
} elseif ($page === 'categories') {
    $preview .= priority_category_links();
} elseif ($page === 'products') {
    $preview .= '<p>Availability and prices can change; check each product page before ordering.</p>';
    $preview .= priority_category_links();
} elseif ($page === 'about-us') {
    $preview .= '<p><a href="/products">View the current online catalogue</a> or <a href="/contact-us">find the pharmacy and contact details</a>.</p>';
} elseif ($page === 'contact-us') {
    $preview .= '<p><a href="tel:03206282666">Call 0320 6282 666</a> · <a href="mailto:contact@zadapharmacy.com">Email contact@zadapharmacy.com</a></p>';
}
$preview .= $catalogLinks;
$preview .= '</main>';
$template = str_replace('<div id="root"></div>', '<div id="root">' . $preview . '</div>', $template);
header('Content-Type: text/html; charset=UTF-8');
header('Cache-Control: public, ' . (in_array($page, ['home', 'products', 'product', 'category', 'categories'], true) ? 'no-cache' : 'max-age=300'));
echo $template;
