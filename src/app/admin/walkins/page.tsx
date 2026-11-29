"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

export default function AdminWalkinsRedirectPage() {
  const router = useRouter();

  useEffect(() => {
    router.replace("/admin/operations?tab=walkins");
  }, [router]);

  return (
    <div className="min-h-[300px] flex flex-col items-center justify-center gap-2 text-xs text-slate-500 font-semibold">
      <div className="w-6 h-6 border-2 border-[#1D68BD] border-t-transparent rounded-full animate-spin" />
      <span>Redirecting to Live Operations &amp; Walk-ins...</span>
    </div>
  );
}
