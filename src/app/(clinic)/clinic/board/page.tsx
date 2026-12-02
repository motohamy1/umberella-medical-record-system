import { redirect } from 'next/navigation';

export default function ClinicBoardPage() {
  redirect('/clinic?tab=schedule');
}
