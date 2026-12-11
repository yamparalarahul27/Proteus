import { notFound } from "next/navigation";
import { StrategyDetail } from "@/components/lab/Strategies";
import { books } from "@/lib/lab/mock-data";

export function generateStaticParams() {
  return books.map((b) => ({ id: b.id }));
}
export default async function StrategyPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const book = books.find((b) => b.id === id);
  if (!book) notFound();
  return <StrategyDetail bookId={book.id} />;
}
