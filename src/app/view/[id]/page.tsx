import { redirect } from 'next/navigation';

interface LegacySharePageProps {
    params: Promise<{ id: string }>;
}

export default async function LegacySharePage({ params }: LegacySharePageProps) {
    const { id } = await params;
    redirect(`/s/${id}`);
}
