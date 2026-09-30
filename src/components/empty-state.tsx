import { Card, CardDescription, CardTitle } from "@/components/ui/card";

/**
 * The honest not-found surface for data pages.
 *
 * It exists so a page can distinguish "nothing scheduled" from "we have no
 * data at all" — both render this component with different copy, and neither
 * pretends a missing table is an empty one.
 */
export function EmptyState({
  title,
  description,
}: {
  title: string;
  description?: string;
}) {
  return (
    <Card className="text-center">
      <CardTitle>{title}</CardTitle>
      {description ? (
        <CardDescription className="mx-auto max-w-md">
          {description}
        </CardDescription>
      ) : null}
    </Card>
  );
}
