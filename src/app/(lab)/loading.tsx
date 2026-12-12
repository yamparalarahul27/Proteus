import { PageLoader } from "@/components/lab/TriangleLoader";

/** Between pages: the triangle traces itself until the next page is ready. */
export default function Loading() {
  return <PageLoader />;
}
