import TOTPCard from "@/components/TOTPCard";
import Link from "next/link";
import { GithubIcon } from "@/components/icons/GithubIcon";
import { BrandMark } from "@/components/BrandMark";
import { HomeTagline } from "@/components/HomeTagline";

export default function Home() {
    return (
        <main className="app-page min-h-dvh">
            <div className="safe-page-padding mx-auto flex min-h-dvh w-full max-w-2xl flex-col items-center">
                <section className="flex w-full flex-1 flex-col items-center justify-center py-3 sm:py-8">
                    <header className="mb-4 flex w-full max-w-[27rem] items-center gap-3 px-1 text-left sm:mb-5 sm:gap-3.5">
                        <BrandMark className="brand-mark h-10 w-10 shrink-0 rounded-[10px] sm:h-12 sm:w-12 sm:rounded-xl" />

                        <div className="min-w-0">
                            <h1 className="text-xl font-extrabold leading-6 tracking-[-0.035em] text-ink sm:text-[1.375rem] sm:leading-7">
                                OTP Share
                            </h1>
                            <p className="mt-0.5 whitespace-nowrap text-xs font-medium leading-4 tracking-[-0.01em] text-muted-ink sm:text-[13px] sm:leading-[18px]">
                                <HomeTagline />
                            </p>
                        </div>
                    </header>

                    <TOTPCard />
                </section>

                <footer className="flex min-h-11 items-center justify-center pb-3 pt-3 sm:pb-5 sm:pt-5">
                    <Link
                        href="https://github.com/Kadxy/OTP-share"
                        target="_blank"
                        rel="noreferrer"
                        className="focus-ring group inline-flex min-h-11 items-center gap-2 rounded-full border border-line bg-surface px-4 text-xs font-semibold text-muted-ink transition-colors hover:border-line-strong hover:text-ink"
                    >
                        <GithubIcon size={14} className="transition-colors" />
                        <span>Kadxy/OTP-share</span>
                    </Link>
                </footer>
            </div>
        </main>
    );
}
