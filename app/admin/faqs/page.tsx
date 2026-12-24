import { requirePageRole } from '@/lib/auth';
import { listFaqs } from '@/lib/faqs';
import { PageHeader } from '@/components/ui/Card';
import { FaqList } from '@/components/faq/FaqList';

export const metadata = { title: 'Common Questions' };
export const dynamic = 'force-dynamic';

export default async function FaqsPage() {
  await requirePageRole('admin');
  const { faqs, loadFailed } = await listFaqs();

  return (
    <>
      <PageHeader title="Common Questions" description="Add the questions leads ask most. Sales reps see them on their side." />
      <FaqList faqs={faqs} loadFailed={loadFailed} canEdit />
    </>
  );
}
