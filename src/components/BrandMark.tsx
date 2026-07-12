import { useId } from 'react';

interface BrandMarkProps {
    className?: string;
    title?: string;
}

export function BrandMark({ className, title = 'OTP Share' }: BrandMarkProps) {
    const gradientId = useId();

    return (
        <svg
            viewBox="0 0 64 64"
            fill="none"
            xmlns="http://www.w3.org/2000/svg"
            className={className}
            role="img"
            aria-label={title}
        >
            <defs>
                <linearGradient id={gradientId} x1="10" y1="8" x2="54" y2="58" gradientUnits="userSpaceOnUse">
                    <stop stopColor="#4F46E5" />
                    <stop offset="1" stopColor="#7C3AED" />
                </linearGradient>
            </defs>

            <rect width="64" height="64" rx="16" fill={`url(#${gradientId})`} />
            <rect x="0.5" y="0.5" width="63" height="63" rx="15.5" stroke="white" strokeOpacity="0.14" />

            <path
                d="M42 19.5A16 16 0 1 0 42 44.5"
                stroke="white"
                strokeWidth="5"
                strokeLinecap="round"
            />
            <path
                d="M31 32H39.5M39.5 32L48 23.5M39.5 32L48 40.5"
                stroke="white"
                strokeWidth="5"
                strokeLinecap="round"
                strokeLinejoin="round"
            />
            <circle cx="48" cy="23.5" r="3.5" fill="#B8F7D4" />
            <circle cx="48" cy="40.5" r="3.5" fill="#B8F7D4" />
        </svg>
    );
}
