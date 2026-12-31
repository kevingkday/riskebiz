#!/usr/bin/env node
/**
 * Generate static country and region pages from hotspots.json, country-pages.json,
 * and country-directory.json.
 *
 * Usage:
 *   node scripts/generate-country-pages.mjs
 *
 * To add a page for a market that is already in hotspots.json:
 *   1. Confirm the hotspot id exists in hotspots.json.
 *   2. Append a page object to country-pages.json with hotspotId, optional slug,
 *      sourced summary paragraphs, and sources.
 *   3. Run this script.
 *   4. Commit the updated JSON, generated HTML under countries/, countries.html,
 *      and sitemap.xml.
 *
 * A page may also omit hotspotId. That path is for a country that is not a map
 * pin. Put name, kind, oecd, coverages, and exposures on the page object.
 * Do not add that country to hotspots.json or to the map. OECD fields must be
 * copied from the current official list. Use a numbered category only when the
 * list prints one. If the list leaves the category blank, set category to null
 * and unclassifiedLabel to the list's own note, such as note (6).
 *
 * Cloudflare Workers static assets serve countries/<slug>.html at /countries/<slug>
 * and countries.html at /countries. The Worker itself does not need a route for
 * these pages. countries/index.html would be served at /countries/ instead, so
 * the index is written as countries.html.
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SITE = "https://riskebiz.com";
const OECD_PAGE = "https://www.oecd.org/en/topics/sub-issues/country-risk-classification.html";
const SITEMAP_START = "    <!-- country-pages:start -->";
const SITEMAP_END = "    <!-- country-pages:end -->";

const COVERAGE_LABELS = {
    political_risk: "Political risk",
    trade_credit: "Trade credit",
    kidnap_ransom: "Kidnap and ransom"
};
const PROVIDER_TYPE_LABELS = {
    ECA: "Export credit agency",
    DFI: "Development finance institution",
    multilateral: "Multilateral",
    insurer: "Insurer",
    MGA: "MGA",
    "Lloyd's market": "Lloyd's market"
};
const LINE_LABELS = {
    political_risk: "Political risk",
    trade_credit: "Trade credit"
};
const RELATIONSHIP_KEYS = new Set(["operations", "exports"]);
const COVERAGE_QUERY = {
    political_risk: "political-risk",
    trade_credit: "trade-credit"
};
const EXPOSURE_LABELS = {
    expropriation: "Expropriation: a government taking, or forcing a transfer of, assets or shareholdings.",
    currency_inconvertibility: "Currency inconvertibility: difficulty converting local currency or transferring funds abroad.",
    political_violence: "Political violence: war, terrorism, riot, or similar events that can interrupt operations.",
    contract_frustration: "Contract frustration: a government action that prevents a contract from being performed.",
    sovereign_default: "Sovereign default: the government failing to pay or restructuring its own debt.",
    buyer_default: "Buyer default: a public or private buyer failing to pay amounts due.",
    sanctions: "Sanctions: restrictions that can block payments, shipments, or dealings with listed parties."
};
const MONTHS = [
    "January", "February", "March", "April", "May", "June",
    "July", "August", "September", "October", "November", "December"
];

function readJson(rel) {
    return JSON.parse(fs.readFileSync(path.join(ROOT, rel), "utf8"));
}

function escapeHtml(value) {
    return String(value ?? "").replace(/[&<>"']/g, (ch) => ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        "\"": "&quot;",
        "'": "&#39;"
    }[ch]));
}

function slugify(name) {
    return String(name)
        .normalize("NFKD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase()
        .replace(/['’]/g, "")
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "");
}

function formatDate(iso) {
    if (!iso || String(iso).length < 10) return "not recorded";
    const [year, month, day] = String(iso).slice(0, 10).split("-").map(Number);
    if (!year || !month || !day) return iso;
    return day + " " + MONTHS[month - 1] + " " + year;
}

function inquireHref(hotspot) {
    const values = (hotspot.coverages || [])
        .map((key) => COVERAGE_QUERY[key])
        .filter(Boolean);
    if (!values.length) return "/inquire.html";
    return "/inquire.html?coverage=" + values.join(",");
}

function oecdLinks(source) {
    return (
        '<p class="country-note"><a href="' + escapeHtml(source) + '" target="_blank" rel="noopener noreferrer">OECD classification list</a>' +
        ' · <a href="' + escapeHtml(OECD_PAGE) + '" target="_blank" rel="noopener noreferrer">OECD classification page</a></p>'
    );
}

function oecdBlock(hotspot) {
    if (hotspot.oecd_category == null && hotspot.oecd_unclassified_label) {
        const valid = hotspot.oecd_valid_as_of
            ? " On the list valid as of " + formatDate(hotspot.oecd_valid_as_of) + ","
            : " On the current OECD list,";
        const noteNumbers = Array.isArray(hotspot.oecd_notes) && hotspot.oecd_notes.length
            ? " note" + (hotspot.oecd_notes.length > 1 ? "s (" : " (") + hotspot.oecd_notes.join("), (") + ") " +
                (hotspot.oecd_notes.length > 1 ? "apply" : "applies") + ":"
            : "";
        const source = hotspot.oecd_source_url || OECD_PAGE;
        return (
            "<p>The official OECD Country Risk Classification does not assign <strong>" + escapeHtml(hotspot.name) +
            "</strong> a numbered category." + escapeHtml(valid) + " the previous and current columns are both unmarked," +
            (noteNumbers ? " and" + escapeHtml(noteNumbers) : " and the list states:") +
            " " + escapeHtml(hotspot.oecd_unclassified_label) +
            " The OECD publishes this classification for official export-credit premium rates. " +
            "It is the OECD's classification, not a Riskebiz score.</p>" +
            oecdLinks(source)
        );
    }
    if (hotspot.oecd_category == null) {
        return (
            "<p>This place is not given an OECD Country Risk Classification category on this site. " +
            "The OECD classification is not a Riskebiz score.</p>" +
            '<p class="country-note"><a href="' + escapeHtml(OECD_PAGE) + '" target="_blank" rel="noopener noreferrer">OECD Country Risk Classification</a></p>'
        );
    }
    const valid = hotspot.oecd_valid_as_of
        ? "valid as of " + formatDate(hotspot.oecd_valid_as_of)
        : "valid-as-of date not recorded";
    const source = hotspot.oecd_source_url || OECD_PAGE;
    const previous = hotspot.oecd_previous == null
        ? ""
        : " The previous category on that list was " + hotspot.oecd_previous + ".";
    const notes = Array.isArray(hotspot.oecd_notes) && hotspot.oecd_notes.length
        ? " The OECD list also applies note" + (hotspot.oecd_notes.length > 1 ? "s" : "") + " (" + hotspot.oecd_notes.join("), (") + ")."
        : "";
    return (
        "<p>The official OECD Country Risk Classification places <strong>" + escapeHtml(hotspot.name) +
        "</strong> in category <strong>" + escapeHtml(String(hotspot.oecd_category)) +
        "</strong>, " + escapeHtml(valid) + "." + previous + notes +
        " The OECD publishes this classification for official export-credit premium rates. " +
        "It is meant to reflect the risk that a country will not be able to repay its external debt, " +
        "including transfer and convertibility risk and force-majeure events. " +
        "It is the OECD's classification, not a Riskebiz score.</p>" +
        oecdLinks(source)
    );
}

function coverageList(hotspot) {
    const items = (hotspot.coverages || []).map((key) => COVERAGE_LABELS[key] || key);
    if (!items.length) return "<p>No coverages are recorded for this market in the current data file.</p>";
    return "<ul>" + items.map((label) => "<li>" + escapeHtml(label) + "</li>").join("") + "</ul>";
}

function exposureList(hotspot) {
    const items = hotspot.exposures || [];
    if (!items.length) {
        if (hotspot.oecd_category == null) {
            return "<p>No specific exposure is recorded on this page. The summary below states the transfer, contract, and permitting points that a cited source supports.</p>";
        }
        return "<p>No additional exposures are recorded beyond the OECD category itself.</p>";
    }
    return "<ul>" + items.map((key) => "<li>" + escapeHtml(EXPOSURE_LABELS[key] || key) + "</li>").join("") + "</ul>";
}

function summaryHtml(page, sourceById) {
    return (page.paragraphs || []).map((paragraph) => {
        const cites = (paragraph.cites || []).map((id) => {
            const source = sourceById.get(id);
            if (!source) throw new Error((page.slug || page.hotspotId || page.name) + " cites unknown source " + id);
            return '<a href="' + escapeHtml(source.url) + '" target="_blank" rel="noopener noreferrer">' + escapeHtml(source.name) + "</a>";
        });
        const citeHtml = cites.length ? ' <span class="country-note">Sources: ' + cites.join("; ") + ".</span>" : "";
        return "<p>" + escapeHtml(paragraph.text) + citeHtml + "</p>";
    }).join("\n                ");
}

function correctionNote(href) {
    return (
        '<p class="country-note">Listed here? <a href="' + escapeHtml(href) +
        '">Request a correction or removal</a>.</p>'
    );
}

function marketsHtml(countryName, directory, correctionHref) {
    const entries = directory && Array.isArray(directory.markets) ? directory.markets : [];
    const intro =
        "<p>This list is informational. It is not an endorsement, and it does not confirm that cover is available. " +
        "Placement is handled by Ocean Falls Insurance Services Limited.</p>";
    if (!entries.length) {
        return intro + "<p>No sourced market entries are recorded for this country.</p>" + correctionNote(correctionHref);
    }
    const items = entries.map((entry) => {
        const typeLabel = PROVIDER_TYPE_LABELS[entry.type] || entry.type;
        const lines = (entry.lines || []).map((key) => LINE_LABELS[key] || key).join(", ");
        return (
            '<li class="country-entry">' +
            '<p class="country-entry-title"><a href="' + escapeHtml(entry.source_url) +
            '" target="_blank" rel="noopener noreferrer">' + escapeHtml(entry.name) + "</a></p>" +
            '<p class="country-entry-meta">' + escapeHtml(typeLabel) +
            (lines ? " · " + escapeHtml(lines) : "") + "</p>" +
            "<p>" + escapeHtml(entry.description) + "</p>" +
            '<p class="country-note">Last verified ' + escapeHtml(formatDate(entry.last_verified)) + ".</p>" +
            "</li>"
        );
    }).join("\n                        ");
    return (
        intro +
        '<ul class="country-directory">\n                        ' + items + "\n                    </ul>" +
        correctionNote(correctionHref)
    );
}

function relationshipList(entry) {
    const raw = entry.relationship;
    const values = Array.isArray(raw) ? raw : raw ? [raw] : [];
    return values.filter((key) => RELATIONSHIP_KEYS.has(key));
}

function relationshipLabel(entry, countryName) {
    const keys = relationshipList(entry);
    const labels = [];
    if (keys.includes("operations")) labels.push("Operations");
    if (keys.includes("exports")) labels.push("Exports to " + countryName);
    return labels.join(" · ");
}

function companiesHtml(countryName, directory, correctionHref) {
    const entries = directory && Array.isArray(directory.canadianCompanies) ? directory.canadianCompanies : [];
    const intro =
        "<p>Canadian companies with published operations in this country, or with a published record of selling or shipping goods or services to it. " +
        "Each note is taken from the company's own website, a filing, or an official government source. The label marks operations, exports, or both.</p>";
    if (!entries.length) {
        return intro + "<p>No sourced Canadian-company entries are recorded for this country.</p>" + correctionNote(correctionHref);
    }
    const items = entries.map((entry) => {
        const relation = relationshipLabel(entry, countryName);
        return (
            '<li class="country-entry">' +
            '<p class="country-entry-title"><a href="' + escapeHtml(entry.source_url) +
            '" target="_blank" rel="noopener noreferrer">' + escapeHtml(entry.name) + "</a></p>" +
            '<p class="country-entry-meta">' + escapeHtml(entry.hq) +
            (relation ? " · " + escapeHtml(relation) : "") + "</p>" +
            "<p>" + escapeHtml(entry.description) + "</p>" +
            '<p class="country-note">Last verified ' + escapeHtml(formatDate(entry.last_verified)) + ".</p>" +
            "</li>"
        );
    }).join("\n                        ");
    return (
        intro +
        '<ul class="country-directory">\n                        ' + items + "\n                    </ul>" +
        correctionNote(correctionHref)
    );
}

function collectSources(hotspot, page) {
    const sources = [];
    const seen = new Set();
    function add(name, url) {
        if (!url || seen.has(url)) return;
        seen.add(url);
        sources.push({ name, url });
    }
    if (hotspot.oecd_source_url) add("OECD Country Risk Classification list", hotspot.oecd_source_url);
    add("OECD Country Risk Classification page", OECD_PAGE);
    if (hotspot.source_url) add("Primary source recorded for this market", hotspot.source_url);
    for (const source of page.sources || []) add(source.name, source.url);
    return sources;
}

function renderPage(hotspot, page, directory, correctionHref) {
    const slug = page.slug || slugify(hotspot.name);
    const canonical = SITE + "/countries/" + slug;
    const kind = hotspot.kind === "region" ? "Region" : "Country";
    const title = "Political risk and trade credit insurance: " + hotspot.name + " | Riskebiz";
    const description = hotspot.oecd_unclassified_label
        ? hotspot.name + " is not assigned a numbered OECD Country Risk Classification. The official list marks it as not reviewed or classified. This page uses sourced public information and is not a Riskebiz score."
        : hotspot.oecd_category == null
        ? hotspot.name + " as a market where political risk or trade credit cover may be relevant. This page uses sourced public information and is not a Riskebiz score."
        : hotspot.name + ": OECD Country Risk Classification category " + hotspot.oecd_category +
            ", recorded coverages, and sourced notes relevant to political risk and trade credit insurance.";
    const sourceById = new Map((page.sources || []).map((source) => [source.id, source]));
    const sources = collectSources(hotspot, page);
    const verified = page.summaryVerified || hotspot.last_verified;
    const onMap = Boolean(hotspot.id);
    const mapHref = onMap ? "/map.html?id=" + encodeURIComponent(hotspot.id) : "/map.html";
    const lead = onMap
        ? "A trade resource on where political risk and trade credit cover are useful. Figures below are taken from the site's market file or from the cited public sources. They are not a Riskebiz score, and they are not a recommendation that cover is available."
        : "A trade resource on where political risk and trade credit cover are useful. Figures below are taken from the cited public sources. They are not a Riskebiz score, and they are not a recommendation that cover is available.";
    const mapNote = onMap
        ? "\n"
        : "\n                <p class=\"country-note\">This country is not pinned on the trade risk map. The map shows markets in OECD categories 5 to 7.</p>\n\n";
    const marketRow = onMap
        ? "\n                            <tr><th scope=\"row\">Market file last verified</th><td>" + escapeHtml(formatDate(hotspot.last_verified)) + "</td></tr>"
        : "";
    const mapButton = onMap
        ? "\n                        <a class=\"btn btn-secondary\" href=\"" + escapeHtml(mapHref) + "\">View on the map</a>"
        : "";

    return `<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <link rel="icon" href="/favicon.ico" sizes="any" />
    <link rel="icon" type="image/png" sizes="32x32" href="/favicon-32x32.png" />
    <link rel="apple-touch-icon" sizes="180x180" href="/apple-touch-icon.png" />
    <title>${escapeHtml(title)}</title>
    <meta name="description" content="${escapeHtml(description)}" />
    <link rel="canonical" href="${escapeHtml(canonical)}" />
    <meta property="og:title" content="${escapeHtml(title)}" />
    <meta property="og:description" content="${escapeHtml(description)}" />
    <meta property="og:type" content="article" />
    <meta property="og:url" content="${escapeHtml(canonical)}" />
    <meta property="og:site_name" content="Riskebiz" />
    <meta property="og:image" content="https://riskebiz.com/og-image.png" />
    <meta property="og:image:width" content="1200" />
    <meta property="og:image:height" content="630" />
    <meta property="og:image:alt" content="Riskebiz — Political Risk &amp; Trade Credit Insurance Resource, published by Ocean Falls Insurance" />
    <meta name="twitter:card" content="summary_large_image" />
    <meta name="twitter:title" content="${escapeHtml(title)}" />
    <meta name="twitter:description" content="${escapeHtml(description)}" />
    <meta name="twitter:image" content="https://riskebiz.com/og-image.png" />
    <link rel="preconnect" href="https://fonts.googleapis.com" />
    <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
    <link href="https://fonts.googleapis.com/css2?family=Inter:wght@300;400;500;600;700&family=Hanken+Grotesk:wght@600;700&family=JetBrains+Mono:wght@500&display=swap" rel="stylesheet" />
    <link href="https://fonts.googleapis.com/css2?family=Material+Symbols+Outlined:opsz,wght,FILL,GRAD@24,300,0,0&display=swap" rel="stylesheet" />
    <link rel="stylesheet" href="/styles.css" />
    <link rel="stylesheet" href="/country.css" />
    <script async src="https://www.googletagmanager.com/gtag/js?id=G-K94CHLMBZ7"></script>
    <script>
        window.dataLayer = window.dataLayer || [];
        function gtag() { dataLayer.push(arguments); }
        gtag('js', new Date());
        gtag('config', 'G-K94CHLMBZ7');
    </script>
</head>
<body>
    <header class="site-header">
        <div class="container header-container">
            <a class="logo-anchor" href="/index.html"><img class="logo-mark" src="/riskebiz-mark.png" alt="" width="30" height="30" />Riskebiz</a>
            <div class="header-actions">
                <nav class="header-nav" aria-label="Primary">
                    <a class="nav-link" href="/map.html">Trade Risk Map</a>
                    <a class="nav-link active" href="/countries">Countries</a>
                    <a class="nav-link" href="/articles.html">Articles</a>
                    <a class="nav-link" href="/index.html#about">About</a>
                </nav>
                <div class="header-cta-group">
                    <a class="btn btn-secondary btn-sm" href="/contact.html">Ask a Question</a>
                    <a class="btn btn-primary btn-sm" href="/inquire.html">Inquire about coverage</a>
                </div>
            </div>
        </div>
    </header>
    <main>
        <article class="country-page">
            <div class="container country-wrap">
                <a class="country-back article-link" href="${escapeHtml(mapHref)}">
                    <span class="material-symbols-outlined" aria-hidden="true" style="font-size: 16px;">arrow_back</span>
                    Back to the trade risk map
                </a>
                <p class="country-kicker">${escapeHtml(kind)}</p>
                <h1>${escapeHtml(hotspot.name)}</h1>
                <p class="country-lead">${lead}</p>
                <div class="country-chips">${(hotspot.coverages || []).map((key) => '<span class="chip">' + escapeHtml(COVERAGE_LABELS[key] || key) + "</span>").join("")}</div>
${mapNote}                <section class="country-panel" aria-labelledby="oecd-title">
                    <h2 id="oecd-title">OECD Country Risk Classification</h2>
                    ${oecdBlock(hotspot)}
                </section>

                <section class="country-panel" aria-labelledby="cover-title">
                    <h2 id="cover-title">Recorded coverages and exposures</h2>
                    <table class="country-meta">
                        <tbody>
                            <tr><th scope="row">Coverages</th><td>${coverageList(hotspot)}</td></tr>
                            <tr><th scope="row">Exposures</th><td>${exposureList(hotspot)}</td></tr>${marketRow}
                            <tr><th scope="row">Page summary checked</th><td>${escapeHtml(formatDate(verified))}</td></tr>
                        </tbody>
                    </table>
                </section>

                <section class="country-panel" aria-labelledby="developments-title">
                    <h2 id="developments-title">Recent developments</h2>
                ${summaryHtml(page, sourceById)}
                </section>

                <section class="country-panel" aria-labelledby="markets-title">
                    <h2 id="markets-title">Political risk and trade credit markets for ${escapeHtml(hotspot.name)}</h2>
                    ${marketsHtml(hotspot.name, directory, correctionHref)}
                </section>

                <section class="country-panel" aria-labelledby="canadian-title">
                    <h2 id="canadian-title">Canadian companies operating in or exporting to ${escapeHtml(hotspot.name)}</h2>
                    ${companiesHtml(hotspot.name, directory, correctionHref)}
                </section>

                <section class="country-panel" aria-labelledby="sources-title">
                    <h2 id="sources-title">Sources</h2>
                    <ul class="country-sources">
                        ${sources.map((source) => '<li><a href="' + escapeHtml(source.url) + '" target="_blank" rel="noopener noreferrer">' + escapeHtml(source.name) + "</a></li>").join("\n                        ")}
                    </ul>
                    <p class="country-note">Last verified ${escapeHtml(formatDate(verified))}.</p>
                </section>

                <section class="country-panel" aria-labelledby="inquire-title">
                    <h2 id="inquire-title">Inquire about coverage</h2>
                    <p>Quotes and placement are handled by Ocean Falls Insurance Services Limited, the licensed insurance agency in British Columbia.</p>
                    <div class="country-actions">
                        <a class="btn btn-primary" href="${escapeHtml(inquireHref(hotspot))}">Inquire about coverage</a>${mapButton}
                    </div>
                </section>

                <p class="country-disclaimer">This page is educational information for exporters and foreign investors. It does not say that a country is unsafe, and it does not confirm that insurance can be placed.</p>
            </div>
        </article>
    </main>
    <footer class="site-footer">
        <div class="container footer-grid">
            <div class="footer-brand">
                <a class="footer-title" href="/index.html">RISKEBIZ</a>
                <p class="footer-desc">Reducing the risk of risky business.</p>
            </div>
            <div>
                <h4 class="footer-heading">Navigation</h4>
                <ul class="footer-links">
                    <li><a href="/index.html">Home</a></li>
                    <li><a href="/map.html">Trade Risk Map</a></li>
                    <li><a href="/articles.html">Articles</a></li>
                    <li><a href="/index.html#about">About</a></li>
                    <li><a href="/inquire.html">Inquire about coverage</a></li>
                    <li><a href="/contact.html">Ask a Question</a></li>
                </ul>
            </div>
            <div>
                <h4 class="footer-heading">Connect</h4>
                <ul class="footer-links">
                    <li>
                        <a class="inline-flex" href="https://www.oceanfallsinsurance.com" target="_blank" rel="noopener noreferrer">
                            Ocean Falls Insurance <span class="material-symbols-outlined" style="font-size: 14px;">open_in_new</span>
                        </a>
                    </li>
                    <li>
                        <a class="inline-flex" href="https://www.linkedin.com/in/kevingkday/" aria-label="Visit Kevin Day's LinkedIn profile" target="_blank" rel="noopener noreferrer">
                            LinkedIn <span class="material-symbols-outlined" style="font-size: 14px;">open_in_new</span>
                        </a>
                    </li>
                </ul>
            </div>
        </div>
        <div class="container footer-disclosure">
            <p>
                riskebiz.com is published by Ocean Falls Insurance Services Limited, a licensed insurance agency in British Columbia (licence LIC-2022-0037261-R01). Insurance quotes and placement are handled by <a href="https://www.oceanfallsinsurance.com" target="_blank" rel="noopener noreferrer">Ocean Falls Insurance</a>.
            </p>
        </div>
        <div class="container footer-bottom">
            <span>&copy; 2026 Ocean Falls Insurance Services Limited.</span>
            <span class="footer-bottom-tagline">Reducing the risk of risky business.</span>
        </div>
    </footer>
    <script src="/script.js"></script>
</body>
</html>
`;
}

function indexOecdLine(item) {
    const source = item.oecd_source_url || OECD_PAGE;
    const sourceHtml = ' <a href="' + escapeHtml(source) + '" target="_blank" rel="noopener noreferrer">OECD classification list</a>';
    if (item.oecd_category == null && item.oecd_unclassified_label) {
        const label = String(item.oecd_unclassified_label);
        const stop = /[.!?]$/.test(label) ? "" : ".";
        return escapeHtml(label) + stop + sourceHtml;
    }
    if (item.oecd_category == null) {
        return "No OECD Country Risk Classification category is recorded on this site." + sourceHtml;
    }
    const valid = item.oecd_valid_as_of
        ? ", valid as of " + formatDate(item.oecd_valid_as_of)
        : "";
    return "OECD Country Risk Classification category " + escapeHtml(String(item.oecd_category)) +
        escapeHtml(valid) + "." + sourceHtml;
}

function renderIndex(pages) {
    const canonical = SITE + "/countries";
    const title = "Country pages | Riskebiz";
    const description = "Country pages for exporters and investors: political risk and trade credit exposures, markets offering cover, and Canadian companies active in each country.";
    const items = pages.slice().sort((a, b) => a.name.localeCompare(b.name)).map((item) => (
        '<li class="country-entry">' +
        '<p class="country-entry-title"><a href="/countries/' + escapeHtml(item.slug) + '">' + escapeHtml(item.name) + "</a></p>" +
        '<p class="country-entry-meta">' + indexOecdLine(item) + "</p>" +
        "</li>"
    )).join("\n                        ");

    return `<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <link rel="icon" href="/favicon.ico" sizes="any" />
    <link rel="icon" type="image/png" sizes="32x32" href="/favicon-32x32.png" />
    <link rel="apple-touch-icon" sizes="180x180" href="/apple-touch-icon.png" />
    <title>${escapeHtml(title)}</title>
    <meta name="description" content="${escapeHtml(description)}" />
    <link rel="canonical" href="${escapeHtml(canonical)}" />
    <meta property="og:title" content="${escapeHtml(title)}" />
    <meta property="og:description" content="${escapeHtml(description)}" />
    <meta property="og:type" content="website" />
    <meta property="og:url" content="${escapeHtml(canonical)}" />
    <meta property="og:site_name" content="Riskebiz" />
    <meta property="og:image" content="https://riskebiz.com/og-image.png" />
    <meta property="og:image:width" content="1200" />
    <meta property="og:image:height" content="630" />
    <meta property="og:image:alt" content="Riskebiz — Political Risk &amp; Trade Credit Insurance Resource, published by Ocean Falls Insurance" />
    <meta name="twitter:card" content="summary_large_image" />
    <meta name="twitter:title" content="${escapeHtml(title)}" />
    <meta name="twitter:description" content="${escapeHtml(description)}" />
    <meta name="twitter:image" content="https://riskebiz.com/og-image.png" />
    <link rel="preconnect" href="https://fonts.googleapis.com" />
    <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
    <link href="https://fonts.googleapis.com/css2?family=Inter:wght@300;400;500;600;700&family=Hanken+Grotesk:wght@600;700&family=JetBrains+Mono:wght@500&display=swap" rel="stylesheet" />
    <link href="https://fonts.googleapis.com/css2?family=Material+Symbols+Outlined:opsz,wght,FILL,GRAD@24,300,0,0&display=swap" rel="stylesheet" />
    <link rel="stylesheet" href="/styles.css" />
    <link rel="stylesheet" href="/country.css" />
    <script async src="https://www.googletagmanager.com/gtag/js?id=G-K94CHLMBZ7"></script>
    <script>
        window.dataLayer = window.dataLayer || [];
        function gtag() { dataLayer.push(arguments); }
        gtag('js', new Date());
        gtag('config', 'G-K94CHLMBZ7');
    </script>
</head>
<body>
    <header class="site-header">
        <div class="container header-container">
            <a class="logo-anchor" href="/index.html"><img class="logo-mark" src="/riskebiz-mark.png" alt="" width="30" height="30" />Riskebiz</a>
            <div class="header-actions">
                <nav class="header-nav" aria-label="Primary">
                    <a class="nav-link" href="/map.html">Trade Risk Map</a>
                    <a class="nav-link active" href="/countries">Countries</a>
                    <a class="nav-link" href="/articles.html">Articles</a>
                    <a class="nav-link" href="/index.html#about">About</a>
                </nav>
                <div class="header-cta-group">
                    <a class="btn btn-secondary btn-sm" href="/contact.html">Ask a Question</a>
                    <a class="btn btn-primary btn-sm" href="/inquire.html">Inquire about coverage</a>
                </div>
            </div>
        </div>
    </header>
    <main>
        <article class="country-page">
            <div class="container country-wrap">
                <p class="country-kicker">Countries</p>
                <h1>Country pages</h1>
                <p class="country-lead">Country pages for exporters and investors: political risk and trade credit exposures, markets offering cover, and Canadian companies active in each country.</p>
                <section class="country-panel" aria-labelledby="country-list-title">
                    <h2 id="country-list-title">Published country pages</h2>
                    <ul class="country-directory">
                        ${items}
                    </ul>
                    <p class="country-note">OECD categories on this list are the OECD's classification, not a Riskebiz score. <a href="${escapeHtml(OECD_PAGE)}" target="_blank" rel="noopener noreferrer">OECD classification page</a></p>
                </section>
                <p class="country-disclaimer">This page is educational information for exporters and foreign investors. It does not say that a country is unsafe, and it does not confirm that insurance can be placed.</p>
            </div>
        </article>
    </main>
    <footer class="site-footer">
        <div class="container footer-grid">
            <div class="footer-brand">
                <a class="footer-title" href="/index.html">RISKEBIZ</a>
                <p class="footer-desc">Reducing the risk of risky business.</p>
            </div>
            <div>
                <h4 class="footer-heading">Navigation</h4>
                <ul class="footer-links">
                    <li><a href="/index.html">Home</a></li>
                    <li><a href="/map.html">Trade Risk Map</a></li>
                    <li><a href="/articles.html">Articles</a></li>
                    <li><a href="/index.html#about">About</a></li>
                    <li><a href="/inquire.html">Inquire about coverage</a></li>
                    <li><a href="/contact.html">Ask a Question</a></li>
                </ul>
            </div>
            <div>
                <h4 class="footer-heading">Connect</h4>
                <ul class="footer-links">
                    <li>
                        <a class="inline-flex" href="https://www.oceanfallsinsurance.com" target="_blank" rel="noopener noreferrer">
                            Ocean Falls Insurance <span class="material-symbols-outlined" style="font-size: 14px;">open_in_new</span>
                        </a>
                    </li>
                    <li>
                        <a class="inline-flex" href="https://www.linkedin.com/in/kevingkday/" aria-label="Visit Kevin Day's LinkedIn profile" target="_blank" rel="noopener noreferrer">
                            LinkedIn <span class="material-symbols-outlined" style="font-size: 14px;">open_in_new</span>
                        </a>
                    </li>
                </ul>
            </div>
        </div>
        <div class="container footer-disclosure">
            <p>
                riskebiz.com is published by Ocean Falls Insurance Services Limited, a licensed insurance agency in British Columbia (licence LIC-2022-0037261-R01). Insurance quotes and placement are handled by <a href="https://www.oceanfallsinsurance.com" target="_blank" rel="noopener noreferrer">Ocean Falls Insurance</a>.
            </p>
        </div>
        <div class="container footer-bottom">
            <span>&copy; 2026 Ocean Falls Insurance Services Limited.</span>
            <span class="footer-bottom-tagline">Reducing the risk of risky business.</span>
        </div>
    </footer>
    <script src="/script.js"></script>
</body>
</html>
`;
}

function sitemapEntries(pages) {
    const indexEntry =
        "    <url>\n" +
        "        <loc>" + SITE + "/countries</loc>\n" +
        "        <lastmod>2026-12-31</lastmod>\n" +
        "        <changefreq>monthly</changefreq>\n" +
        "        <priority>0.75</priority>\n" +
        "    </url>";
    const pageEntries = pages.map((page) => (
        "    <url>\n" +
        "        <loc>" + SITE + "/countries/" + page.slug + "</loc>\n" +
        "        <lastmod>2026-12-31</lastmod>\n" +
        "        <changefreq>monthly</changefreq>\n" +
        "        <priority>0.70</priority>\n" +
        "    </url>"
    )).join("\n");
    return indexEntry + "\n" + pageEntries;
}

function updateSitemap(pages) {
    const sitemapPath = path.join(ROOT, "sitemap.xml");
    let xml = fs.readFileSync(sitemapPath, "utf8");
    const block = SITEMAP_START + "\n" + sitemapEntries(pages) + "\n" + SITEMAP_END;
    if (xml.includes(SITEMAP_START) && xml.includes(SITEMAP_END)) {
        xml = xml.replace(new RegExp(SITEMAP_START + "[\\s\\S]*?" + SITEMAP_END), block);
    } else {
        xml = xml.replace("</urlset>", block + "\n</urlset>");
    }
    fs.writeFileSync(sitemapPath, xml);
}

function marketFromPage(page) {
    if (!page.slug) throw new Error("a page without hotspotId needs a slug");
    if (!page.name) throw new Error(page.slug + " needs a name");
    const oecd = page.oecd;
    if (!oecd || !oecd.validAsOf) throw new Error(page.slug + " needs oecd.validAsOf copied from the official list");
    if (!Object.prototype.hasOwnProperty.call(oecd, "category")) throw new Error(page.slug + " needs oecd.category");
    if (oecd.category == null && !oecd.unclassifiedLabel) {
        throw new Error(page.slug + " has no numbered OECD category and no unclassifiedLabel");
    }
    if (oecd.category != null && !Number.isInteger(oecd.category)) {
        throw new Error(page.slug + " oecd.category must be an integer or null");
    }
    const coverages = page.coverages || [];
    const exposures = page.exposures || [];
    for (const key of coverages) {
        if (!COVERAGE_LABELS[key]) throw new Error(page.slug + " has unknown coverage " + key);
    }
    for (const key of exposures) {
        if (!EXPOSURE_LABELS[key]) throw new Error(page.slug + " has unknown exposure " + key);
    }
    return {
        id: null,
        name: page.name,
        kind: page.kind || "country",
        oecd_category: oecd.category,
        oecd_previous: oecd.previous == null ? null : oecd.previous,
        oecd_valid_as_of: oecd.validAsOf,
        oecd_source_url: oecd.sourceUrl || "https://www.oecd.org/content/dam/oecd/en/topics/policy-sub-issues/country-risk-classification/cre-crc-current-english.pdf",
        oecd_notes: Array.isArray(oecd.notes) ? oecd.notes : [],
        oecd_unclassified_label: oecd.unclassifiedLabel || null,
        coverages,
        exposures,
        last_verified: page.summaryVerified || null,
        source_url: null
    };
}

function main() {
    const hotspotData = readJson("hotspots.json");
    const pageData = readJson("country-pages.json");
    const directoryData = readJson("country-directory.json");
    const directoryBySlug = directoryData.countries || {};
    const correctionHref = directoryData.correctionHref || "/contact.html";
    const hotspots = Array.isArray(hotspotData.hotspots) ? hotspotData.hotspots : [];
    const byId = new Map(hotspots.map((hotspot) => [hotspot.id, hotspot]));
    const pages = Array.isArray(pageData.pages) ? pageData.pages : [];
    if (!pages.length) throw new Error("country-pages.json has no pages");

    const outDir = path.join(ROOT, "countries");
    fs.mkdirSync(outDir, { recursive: true });

    const written = [];
    const slugs = new Set();
    for (const page of pages) {
        const hotspot = page.hotspotId ? byId.get(page.hotspotId) : marketFromPage(page);
        if (page.hotspotId && !hotspot) throw new Error("hotspotId not found in hotspots.json: " + page.hotspotId);
        const slug = page.slug || slugify(hotspot.name);
        if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) throw new Error("invalid slug: " + slug);
        if (slugs.has(slug)) throw new Error("duplicate slug: " + slug);
        slugs.add(slug);
        const directory = directoryBySlug[slug];
        if (!directory) throw new Error("country-directory.json has no entry for " + slug);
        for (const entry of directory.markets || []) {
            if (!entry.name || !PROVIDER_TYPE_LABELS[entry.type] || !entry.description || !entry.source_url || !entry.last_verified) {
                throw new Error(slug + " has an incomplete market entry");
            }
            for (const line of entry.lines || []) {
                if (!LINE_LABELS[line]) throw new Error(slug + " market " + entry.name + " has unknown line " + line);
            }
        }
        for (const entry of directory.canadianCompanies || []) {
            if (!entry.name || !entry.hq || !entry.description || !entry.source_url || !entry.last_verified) {
                throw new Error(slug + " has an incomplete Canadian-company entry");
            }
            const relationships = relationshipList(entry);
            if (!relationships.length) {
                throw new Error(slug + " company " + entry.name + " needs relationship operations, exports, or both");
            }
            const raw = Array.isArray(entry.relationship) ? entry.relationship : [entry.relationship];
            for (const key of raw) {
                if (!RELATIONSHIP_KEYS.has(key)) {
                    throw new Error(slug + " company " + entry.name + " has unknown relationship " + key);
                }
            }
        }
        const html = renderPage(hotspot, { ...page, slug }, directory, correctionHref);
        fs.writeFileSync(path.join(outDir, slug + ".html"), html);
        written.push({
            slug,
            name: hotspot.name,
            id: hotspot.id,
            oecd_category: hotspot.oecd_category,
            oecd_unclassified_label: hotspot.oecd_unclassified_label,
            oecd_valid_as_of: hotspot.oecd_valid_as_of,
            oecd_source_url: hotspot.oecd_source_url
        });
    }

    const keep = new Set(written.map((item) => item.slug + ".html"));
    for (const file of fs.readdirSync(outDir)) {
        if (file.endsWith(".html") && !keep.has(file)) fs.unlinkSync(path.join(outDir, file));
    }

    fs.writeFileSync(path.join(ROOT, "countries.html"), renderIndex(written));
    updateSitemap(written);
    console.log("Wrote " + written.length + " country pages:");
    for (const item of written) console.log("  /countries/" + item.slug + "  (" + item.name + ")");
    console.log("Wrote /countries  (countries.html)");
}

main();
