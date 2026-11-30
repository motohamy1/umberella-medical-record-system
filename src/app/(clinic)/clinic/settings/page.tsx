import { redirect } from 'next/navigation';

export default function ClinicSettingsPage() {
  redirect('/clinic?tab=settings');
}
