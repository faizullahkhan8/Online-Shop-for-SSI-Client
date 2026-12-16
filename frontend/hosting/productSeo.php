<?php
declare(strict_types=1);

function product_slug_value(mixed $slug): string {
    if (!is_string($slug) || strlen($slug) > 120 || !preg_match('/^[a-z0-9]+(?:-[a-z0-9]+)*$/D', $slug)) return '';
    return preg_match('/^[a-f0-9]{24}$/D', $slug) ? '' : $slug;
}

function storefront_product_path(array $product): string {
    $slug = product_slug_value($product['slug'] ?? null);
    return '/product/' . ($slug ?: (string) ($product['_id'] ?? ''));
}

function storefront_product(string $reference): array {
    $key = strtolower($reference);
    $usesId = preg_match('/^[a-f0-9]{24}$/D', $key) === 1;
    if (!$usesId && product_slug_value($key) === '') {
        http_response_code(404);
        exit('Product not found');
    }
    $ch = curl_init('https://api.zadapharmacy.com/api/products/get/' . rawurlencode($key) . '?view=detail');
    if ($ch === false) {
        http_response_code(503);
        exit('Product details are temporarily unavailable');
    }
    curl_setopt_array($ch, [
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_CONNECTTIMEOUT => 2,
        CURLOPT_TIMEOUT => 5,
        CURLOPT_FOLLOWLOCATION => false,
    ]);
    $body = curl_exec($ch);
    $status = curl_getinfo($ch, CURLINFO_HTTP_CODE);
    curl_close($ch);
    if ($status === 404) {
        http_response_code(404);
        exit('Product not found');
    }
    $data = $status === 200 && is_string($body) ? json_decode($body, true) : null;
    $product = $data['product'] ?? null;
    $matchesReference = is_array($product) && ($usesId
        ? ($product['_id'] ?? '') === $key
        : ($product['slug'] ?? '') === $key || ($data['redirectedFrom'] ?? '') === $key);
    if (!$matchesReference) {
        http_response_code(503);
        header('Retry-After: 60');
        exit('Product details are temporarily unavailable');
    }
    $canonicalPath = storefront_product_path($product);
    $requested = $_SERVER['REQUEST_URI'] ?? $canonicalPath;
    if (parse_url($requested, PHP_URL_PATH) !== $canonicalPath) {
        $query = parse_url($requested, PHP_URL_QUERY);
        $suffix = is_string($query) && $query !== '' && !preg_match('/[\x00-\x20\x7f]/', $query) ? '?' . $query : '';
        header('Location: https://zadapharmacy.com' . $canonicalPath . $suffix, true, 301);
        exit;
    }
    return $product;
}
