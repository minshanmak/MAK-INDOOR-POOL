"use client";

import React from "react";
import AuditLogsView from "@/components/admin/AuditLogsView";

export default function AdminAuditLogsPage() {
  return (
    <div className="admin-page space-y-5">
      <AuditLogsView showHeader={true} />
    </div>
  );
}
