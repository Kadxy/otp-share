import { SecureShareView } from '@/components/SecureShareView';
import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';

interface SecureSharePageProps {
    params: Promise<{ id: string }>;
}

export async function generateMetadata(): Promise<Metadata> {
    const t = await getTranslations('metadata');

    return {
        title: t('secureShareTitle'),
        description: t('secureShareDescription'),
        robots: {
            index: false,
            follow: false,
        },
    };
}

export default async function SecureSharePage({ params }: SecureSharePageProps) {
    const { id } = await params;

    return (
        <>
            <SecureShareView id={id} />
            <noscript>
                <div className="mx-auto max-w-lg px-4 pb-8 text-xs text-muted-ink">
                    <p>
                        Plain-text / JSON API: fetch plain text via{' '}
                        <code>GET /api/share/{id}?format=text</code> (or send{' '}
                        <code>Accept: text/plain</code> to <code>/s/{id}</code>), or JSON via{' '}
                        <code>GET /api/share/{id}</code>.
                    </p>
                    <p>
                        One-time links are consumed on the first API read and return 10–12
                        upcoming codes (at least 3 minutes). If early revocation is enabled, send{' '}
                        <code>DELETE /api/share/{id}</code> to revoke early.
                    </p>
                </div>
            </noscript>
        </>
    );
}
