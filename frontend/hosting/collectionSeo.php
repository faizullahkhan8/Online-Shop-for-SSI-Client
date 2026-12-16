<?php
declare(strict_types=1);

/** Read only the public collection metadata from the same API used by the SPA. */
function collection_seo_request(string $tail): array {
    $curl = curl_init('https://api.zadapharmacy.com/api/collections' . $tail);
    if ($curl === false) return [503, []];
    curl_setopt_array($curl, [
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_CONNECTTIMEOUT_MS => 600,
        CURLOPT_TIMEOUT_MS => 1800,
        CURLOPT_HTTPHEADER => ['Accept: application/json'],
    ]);
    $body = curl_exec($curl);
    $status = (int) curl_getinfo($curl, CURLINFO_RESPONSE_CODE);
    curl_close($curl);
    $payload = is_string($body) ? json_decode($body, true) : null;
    return [$status, is_array($payload) ? $payload : []];
}

function collection_seo_valid_slug(string $slug): bool {
    return $slug !== 'admin' && strlen($slug) <= 100 && preg_match('/^[a-z0-9]+(?:-[a-z0-9]+)*$/D', $slug) === 1;
}

function collection_sitemap_paths(): array {
    [$status, $payload] = collection_seo_request('');
    if ($status !== 200) return [];
    $paths = [];
    foreach (($payload['collections'] ?? []) as $entry) {
        $slug = $entry['slug'] ?? '';
        if (is_string($slug) && collection_seo_valid_slug($slug)) $paths[] = '/collections/' . $slug;
    }
    return $paths;
}

function render_collection_shell(string $template, string $slug): never {
    [$status, $payload] = collection_seo_valid_slug($slug)
        ? collection_seo_request('/' . rawurlencode($slug) . '?view=summary')
        : [404, []];
    $collection = $status === 200 && is_array($payload['collection'] ?? null) ? $payload['collection'] : null;
    $title = !$collection ? 'Collection unavailable | Zada Pharmacy' : $collection['title'] . ' | Zada Pharmacy';
    $description = $collection['description'] ?? '';
    if ($description === '') $description = 'Browse products in this Zada Pharmacy collection.';

    if (!$collection) http_response_code($status === 404 ? 404 : 503);
    if (!$collection || ($collection['visibility'] ?? '') !== 'discoverable') header('X-Robots-Tag: noindex');
    header('Content-Type: text/html; charset=UTF-8');
    header('Cache-Control: private, no-store');

    $escape = static fn(string $value): string => htmlspecialchars($value, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');
    $template = preg_replace_callback('~<title>.*?</title>~s', static fn() => '<title>' . $escape($title) . '</title>', $template, 1) ?? $template;
    $template = preg_replace_callback('~<meta name="description"[^>]*>~i', static fn() => '<meta name="description" content="' . $escape($description) . '">', $template, 1) ?? $template;
    if ($collection) {
        $url = $escape('https://zadapharmacy.com/collections/' . $slug);
        $meta = '<link rel="canonical" href="' . $url . '">' . "\n";
        $meta .= '<meta property="og:title" content="' . $escape($title) . '">' . "\n";
        $meta .= '<meta property="og:description" content="' . $escape($description) . '">' . "\n";
        $image = $collection['coverImage'] ?? '';
        if (is_string($image) && str_starts_with($image, 'https://')) {
            $meta .= '<meta property="og:image" content="' . $escape($image) . '">' . "\n";
        }
        $template = str_replace('</head>', $meta . '</head>', $template);
    }
    echo $template;
    exit;
}
