'use client';

// Legacy component entry point: use the same authenticated workspace and real
// dashboard as the current dashboard route, rather than a development shell.
import { AppShell } from './app-shell';
import { DashboardSummary } from './dashboard-summary';

export function DashboardShell() {
  return <AppShell><DashboardSummary /></AppShell>;
}
