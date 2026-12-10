export type ResponseFormat = 'json' | 'text';

function getMediaTypeQuality(acceptHeader: string | null, targetType: string): number {
    if (!acceptHeader) return 0;

    let bestQuality = 0;

    for (const range of acceptHeader.toLowerCase().split(',')) {
        const [mediaType, ...parameters] = range.split(';').map((part) => part.trim());

        if (mediaType !== targetType) continue;

        let quality = 1;
        let valid = true;

        for (const parameter of parameters) {
            const match = /^q\s*=\s*(.+)$/.exec(parameter);
            if (!match) continue;

            const parsed = Number(match[1]);
            if (!Number.isFinite(parsed) || parsed < 0 || parsed > 1) {
                valid = false;
                break;
            }
            quality = parsed;
            break;
        }

        if (valid && quality > bestQuality) {
            bestQuality = quality;
        }
    }

    return bestQuality;
}

export function prefersPlainText(
    acceptHeader: string | null,
    defaultMediaType: 'application/json' | 'text/html' = 'application/json',
): boolean {
    const plainTextQuality = getMediaTypeQuality(acceptHeader, 'text/plain');
    if (plainTextQuality <= 0) return false;

    const defaultQuality = getMediaTypeQuality(acceptHeader, defaultMediaType);
    return plainTextQuality > defaultQuality;
}

export function readResponseFormat(
    request: Request,
    explicitFormat: string | null,
): ResponseFormat | null {
    if (explicitFormat !== null) {
        const normalized = explicitFormat.toLowerCase();
        return normalized === 'json' || normalized === 'text' ? normalized : null;
    }

    return prefersPlainText(request.headers.get('accept'), 'application/json') ? 'text' : 'json';
}
