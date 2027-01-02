/**
 * Cloudflare Worker for riskebiz.com
 * - Handles POST /api/coverage-inquiry using Cloudflare Email Service (send_email binding)
 * - Handles POST /api/contact (general questions) using Cloudflare Email Service
 * - Serves all other routes from static ASSETS
 */

const ALLOWED_COVERAGES = new Map([
    ['political-risk', 'Political risk'],
    ['trade-credit', 'Trade credit'],
    ['contract-frustration', 'Contract frustration'],
    ['political-violence', 'Political violence'],
    ['other', 'Other'],
]);

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export default {
    async fetch(request, env) {
        const url = new URL(request.url);

        if (url.pathname === '/api/coverage-inquiry') {
            if (request.method === 'POST') {
                return handleCoverageInquiry(request, env);
            }
            return jsonResponse({ ok: false, error: 'Method not allowed.' }, 405, {
                Allow: 'POST',
            });
        }

        if (url.pathname === '/api/contact') {
            if (request.method === 'POST') {
                return handleGeneralContact(request, env);
            }
            return jsonResponse({ ok: false, error: 'Method not allowed.' }, 405, {
                Allow: 'POST',
            });
        }

        return env.ASSETS.fetch(request);
    },
};

async function handleCoverageInquiry(request, env) {
    let payload;
    const contentType = request.headers.get('content-type') || '';

    try {
        if (contentType.includes('application/json')) {
            payload = await request.json();
        } else if (
            contentType.includes('application/x-www-form-urlencoded') ||
            contentType.includes('multipart/form-data')
        ) {
            const formData = await request.formData();
            payload = {
                name: formData.get('name'),
                company: formData.get('company'),
                email: formData.get('email'),
                phone: formData.get('phone'),
                provinceCountry: formData.get('provinceCountry'),
                coverages: formData.getAll('coverages'),
                countriesBuyers: formData.get('countriesBuyers'),
                exposureValue: formData.get('exposureValue'),
                message: formData.get('message'),
                website: formData.get('website'),
            };
        } else {
            return jsonResponse({ ok: false, error: 'Unsupported content type.' }, 415);
        }
    } catch {
        return jsonResponse({ ok: false, error: 'Invalid request body.' }, 400);
    }

    // Honeypot check: silently accept bot submissions without sending email
    if (cleanText(payload?.website, 200)) {
        return jsonResponse({ ok: true }, 200);
    }

    const name = cleanText(payload?.name, 120);
    const company = cleanText(payload?.company, 160);
    const email = cleanText(payload?.email, 254);
    const phone = cleanText(payload?.phone, 60);
    const provinceCountry = cleanText(payload?.provinceCountry, 120);
    const countriesBuyers = cleanText(payload?.countriesBuyers, 500);
    const exposureValue = cleanText(payload?.exposureValue, 120);
    const message = cleanText(payload?.message, 4000);

    const rawCoverages = Array.isArray(payload?.coverages)
        ? payload.coverages
        : payload?.coverages
            ? [payload.coverages]
            : [];
    const coverages = rawCoverages
        .map((c) => String(c || '').trim().toLowerCase())
        .filter((c) => ALLOWED_COVERAGES.has(c))
        .map((c) => ALLOWED_COVERAGES.get(c));

    if (!name) {
        return jsonResponse({ ok: false, error: 'Please enter your name.' }, 400);
    }
    if (!company) {
        return jsonResponse({ ok: false, error: 'Please enter your company name.' }, 400);
    }
    if (!email || !EMAIL_REGEX.test(email)) {
        return jsonResponse({ ok: false, error: 'Please enter a valid work email address.' }, 400);
    }
    if (!provinceCountry) {
        return jsonResponse({ ok: false, error: 'Please enter your province or country.' }, 400);
    }
    if (coverages.length === 0) {
        return jsonResponse({ ok: false, error: 'Please select at least one coverage of interest.' }, 400);
    }
    if (!message) {
        return jsonResponse({ ok: false, error: 'Please include a brief message about your coverage needs.' }, 400);
    }

    if (!env.EMAIL || typeof env.EMAIL.send !== 'function') {
        console.error(JSON.stringify({ event: 'coverage_inquiry_missing_binding' }));
        return jsonResponse(
            {
                ok: false,
                error: 'Email delivery is not configured yet. Please contact Ocean Falls Insurance directly.',
            },
            503
        );
    }

    const toEmail = env.INQUIRY_TO_EMAIL || 'kevin@riskebiz.com';
    const fromEmail = env.INQUIRY_FROM_EMAIL || 'inquiries@riskebiz.com';
    const submittedAt = new Date().toISOString();
    const subject = `Coverage Inquiry: ${company} (${coverages.join(', ')})`.slice(0, 180);

    const textLines = [
        'New Coverage Inquiry from riskebiz.com',
        '======================================',
        `Submitted: ${submittedAt}`,
        '',
        `Name: ${name}`,
        `Company: ${company}`,
        `Work email: ${email}`,
        `Phone: ${phone || 'Not provided'}`,
        `Province / Country: ${provinceCountry}`,
        `Coverage of interest: ${coverages.join(', ')}`,
        `Countries or buyers involved: ${countriesBuyers || 'Not provided'}`,
        `Approximate contract or exposure value: ${exposureValue || 'Not provided'}`,
        '',
        'Message:',
        message,
        '',
        '--',
        'Sent via riskebiz.com coverage inquiry form (Ocean Falls Insurance Services Limited).',
    ];

    const htmlBody = `
        <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; color: #191c1e; line-height: 1.5; max-width: 640px;">
            <h2 style="margin: 0 0 16px; font-size: 20px; color: #000000;">New Coverage Inquiry — riskebiz.com</h2>
            <table style="width: 100%; border-collapse: collapse; margin-bottom: 20px;">
                ${htmlRow('Name', name)}
                ${htmlRow('Company', company)}
                ${htmlRow('Work email', email)}
                ${htmlRow('Phone', phone || 'Not provided')}
                ${htmlRow('Province / Country', provinceCountry)}
                ${htmlRow('Coverage of interest', coverages.join(', '))}
                ${htmlRow('Countries or buyers involved', countriesBuyers || 'Not provided')}
                ${htmlRow('Approx. contract / exposure value', exposureValue || 'Not provided')}
            </table>
            <h3 style="margin: 0 0 8px; font-size: 14px; text-transform: uppercase; letter-spacing: 0.05em; color: #45464d;">Message</h3>
            <div style="padding: 16px; background: #f2f4f6; border: 1px solid #e2e8f0; white-space: pre-wrap;">${escapeHtml(message)}</div>
            <p style="margin-top: 20px; font-size: 12px; color: #515f74;">
                Submitted ${escapeHtml(submittedAt)} via riskebiz.com for Ocean Falls Insurance Services Limited.
            </p>
        </div>
    `.trim();

    try {
        await env.EMAIL.send({
            to: toEmail,
            from: {
                email: fromEmail,
                name: 'Riskebiz Coverage Inquiry',
            },
            replyTo: email,
            subject,
            text: textLines.join('\n'),
            html: htmlBody,
        });

        console.log(
            JSON.stringify({
                event: 'coverage_inquiry_sent',
                coverages,
                hasPhone: Boolean(phone),
                hasExposureValue: Boolean(exposureValue),
            })
        );

        return jsonResponse({ ok: true }, 200);
    } catch (error) {
        console.error(
            JSON.stringify({
                event: 'coverage_inquiry_send_failed',
                message: error instanceof Error ? error.message : String(error),
            })
        );
        return jsonResponse(
            {
                ok: false,
                error: 'We could not send your inquiry right now. Please try again shortly or reach out via Ocean Falls Insurance.',
            },
            502
        );
    }
}

function cleanText(value, maxLength) {
    if (typeof value !== 'string') return '';
    return value.replace(/\r\n/g, '\n').trim().slice(0, maxLength);
}

async function handleGeneralContact(request, env) {
    let payload;
    const contentType = request.headers.get('content-type') || '';

    try {
        if (contentType.includes('application/json')) {
            payload = await request.json();
        } else if (
            contentType.includes('application/x-www-form-urlencoded') ||
            contentType.includes('multipart/form-data')
        ) {
            const formData = await request.formData();
            payload = {
                name: formData.get('name'),
                company: formData.get('company'),
                email: formData.get('email'),
                message: formData.get('message'),
                topic: formData.get('topic'),
                pageUrl: formData.get('pageUrl'),
                website: formData.get('website'),
            };
        } else {
            return jsonResponse({ ok: false, error: 'Unsupported content type.' }, 415);
        }
    } catch {
        return jsonResponse({ ok: false, error: 'Invalid request body.' }, 400);
    }

    // Honeypot check: silently accept bot submissions without sending email
    if (cleanText(payload?.website, 200)) {
        return jsonResponse({ ok: true }, 200);
    }

    const name = cleanText(payload?.name, 120);
    const company = cleanText(payload?.company, 160);
    const email = cleanText(payload?.email, 254);
    const message = cleanText(payload?.message, 4000);
    const topic = cleanText(payload?.topic, 120);
    const pageUrl = cleanText(payload?.pageUrl, 300);

    if (!name) {
        return jsonResponse({ ok: false, error: 'Please enter your name.' }, 400);
    }
    if (!email || !EMAIL_REGEX.test(email)) {
        return jsonResponse({ ok: false, error: 'Please enter a valid email address.' }, 400);
    }
    if (!message) {
        return jsonResponse({ ok: false, error: 'Please enter your question or message.' }, 400);
    }

    if (!env.EMAIL || typeof env.EMAIL.send !== 'function') {
        console.error(JSON.stringify({ event: 'contact_missing_binding' }));
        return jsonResponse(
            {
                ok: false,
                error: 'Email delivery is not configured yet. Please contact Ocean Falls Insurance directly.',
            },
            503
        );
    }

    const toEmail = env.INQUIRY_TO_EMAIL || 'kevin@riskebiz.com';
    const fromEmail = env.INQUIRY_FROM_EMAIL || 'inquiries@riskebiz.com';
    const submittedAt = new Date().toISOString();
    const subject = (company ? `Riskebiz Question: ${name} (${company})` : `Riskebiz Question: ${name}`).slice(0, 180);

    const textLines = [
        'New Question from riskebiz.com',
        '==============================',
        `Submitted: ${submittedAt}`,
        '',
        `Name: ${name}`,
        `Company: ${company || 'Not provided'}`,
        `Email: ${email}`,
        ...(topic ? [`Topic: ${topic}`] : []),
        ...(pageUrl ? [`Page: ${pageUrl}`] : []),
        '',
        'Question / Message:',
        message,
        '',
        '--',
        'Sent via riskebiz.com contact form (Ocean Falls Insurance Services Limited).',
    ];

    const htmlBody = `
        <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; color: #191c1e; line-height: 1.5; max-width: 640px;">
            <h2 style="margin: 0 0 16px; font-size: 20px; color: #000000;">New Question — riskebiz.com</h2>
            <table style="width: 100%; border-collapse: collapse; margin-bottom: 20px;">
                ${htmlRow('Name', name)}
                ${htmlRow('Company', company || 'Not provided')}
                ${htmlRow('Email', email)}
                ${topic ? htmlRow('Topic', topic) : ''}
                ${pageUrl ? htmlRow('Page', pageUrl) : ''}
            </table>
            <h3 style="margin: 0 0 8px; font-size: 14px; text-transform: uppercase; letter-spacing: 0.05em; color: #45464d;">Question / Message</h3>
            <div style="padding: 16px; background: #f2f4f6; border: 1px solid #e2e8f0; white-space: pre-wrap;">${escapeHtml(message)}</div>
            <p style="margin-top: 20px; font-size: 12px; color: #515f74;">
                Submitted ${escapeHtml(submittedAt)} via riskebiz.com for Ocean Falls Insurance Services Limited.
            </p>
        </div>
    `.trim();

    try {
        await env.EMAIL.send({
            to: toEmail,
            from: {
                email: fromEmail,
                name: 'Riskebiz Contact Form',
            },
            replyTo: email,
            subject,
            text: textLines.join('\n'),
            html: htmlBody,
        });

        console.log(
            JSON.stringify({
                event: 'contact_sent',
                hasCompany: Boolean(company),
                hasTopic: Boolean(topic),
            })
        );

        return jsonResponse({ ok: true }, 200);
    } catch (error) {
        console.error(
            JSON.stringify({
                event: 'contact_send_failed',
                message: error instanceof Error ? error.message : String(error),
            })
        );
        return jsonResponse(
            {
                ok: false,
                error: 'We could not send your message right now. Please try again shortly or reach out via Ocean Falls Insurance.',
            },
            502
        );
    }
}

function escapeHtml(value) {
    return String(value ?? '').replace(/[&<>"']/g, (ch) => ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;',
    }[ch]));
}

function htmlRow(label, value) {
    return `<tr><td style="padding: 8px 12px 8px 0; border-bottom: 1px solid #e2e8f0; font-weight: 600; vertical-align: top; width: 220px;">${escapeHtml(label)}</td><td style="padding: 8px 0; border-bottom: 1px solid #e2e8f0; vertical-align: top;">${escapeHtml(value)}</td></tr>`;
}

function jsonResponse(body, status, extraHeaders = {}) {
    return new Response(JSON.stringify(body), {
        status,
        headers: {
            'Content-Type': 'application/json; charset=utf-8',
            'Cache-Control': 'no-store',
            ...extraHeaders,
        },
    });
}
