import { redirect } from 'next/navigation';

export default function ClinicInboxPage() {
  redirect('/clinic?tab=reception');
}
