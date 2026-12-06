export function PageHeading({
  title,
  actions,
}: {
  eyebrow?: string;
  title: string;
  description?: string;
  actions?: React.ReactNode;
}) {
  return (
    <header className="mb-7 flex flex-wrap items-start justify-between gap-4">
      <h2 className="text-3xl font-semibold tracking-tight">{title}</h2>
      {actions}
    </header>
  );
}
