import { Suspense } from "react";
import { Navbar } from "@/components/Navbar";
import { PublicFooter } from "@/components/PublicFooter";
import { SeasonSwitch } from "@/components/SeasonSwitch";
import { SetupNotice } from "@/components/SetupNotice";
import { HashRedirect } from "@/components/HashRedirect";
import { getSiteData } from "@/lib/get-site";
import { CURRENT_SEASON } from "@/lib/season";

export const revalidate = 60;

export default async function PublicLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  if (!process.env.NEXT_PUBLIC_SUPABASE_URL) {
    return (
      <SetupNotice message="NEXT_PUBLIC_SUPABASE_URL no definida (.env.local)" />
    );
  }

  try {
    await getSiteData(CURRENT_SEASON);
  } catch (e) {
    return (
      <SetupNotice message={e instanceof Error ? e.message : String(e)} />
    );
  }

  return (
    <>
      <HashRedirect />
      <Suspense fallback={null}>
        <Navbar />
      </Suspense>
      <Suspense fallback={null}>
        <SeasonSwitch />
      </Suspense>
      <div className="public-body">{children}</div>
      {process.env.NEXT_PUBLIC_LOCAL_ADMIN && (
        <p className="local-note">
          Copia local. Los tiempos y resultados de 2027 son de prueba.
        </p>
      )}
      <Suspense fallback={null}>
        <PublicFooter />
      </Suspense>
    </>
  );
}
