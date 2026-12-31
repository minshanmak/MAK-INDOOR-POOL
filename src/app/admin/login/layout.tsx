import type { Metadata } from "next";
import React from "react";

export const metadata: Metadata = {
  title: "Staff sign-in | M.A.K Indoor Pool",
  robots: {
    index: false,
    follow: false,
  },
};

export default function AdminLoginLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return <>{children}</>;
}
