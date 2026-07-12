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
    return <SecureShareView id={id} />;
}
