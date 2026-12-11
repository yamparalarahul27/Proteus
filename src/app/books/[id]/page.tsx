import { notFound } from "next/navigation";
import { PaperDashboard } from "@/components/lab/PaperDashboard";
import { books } from "@/lib/lab/mock-data";
export function generateStaticParams() {
  return books.map((b) => ({ id: b.id }));
}
export default async function BookPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const book = books.find((b) => b.id === id);
  if (!book) notFound();
  return <PaperDashboard view="books" bookId={book.id} />;
}
