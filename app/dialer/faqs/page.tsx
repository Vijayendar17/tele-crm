import { requirePageRole } from '@/lib/auth';
import { listFaqs } from '@/lib/faqs';
import { PageHeader } from '@/components/ui/Card';
import { FaqList } from '@/components/faq/FaqList';

export const metadata = { title: 'Common Questions' };
export const dynamic = 'force-dynamic';

export default async function FaqsPage() {
  await requirePageRole('sales');
  const { faqs, loadFailed } = await listFaqs();

  return (
    <>
      <PageHeader title="Common Questions" description="Questions leads often ask, and how to answer them." />
      <FaqList faqs={faqs} loadFailed={loadFailed} />
    </>
  );
}
