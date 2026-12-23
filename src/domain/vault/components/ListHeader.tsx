interface ListHeaderProps {
  title: string;
  description: string;
  children?: React.ReactNode;
}

export default function ListHeader({ title, description, children }: ListHeaderProps) {
  return (
    <div className="flex flex-none flex-wrap items-center gap-2 px-3 pt-1 pb-3">
      <div className="min-w-48 flex-1">
        <h1 className="text-[15px] font-semibold">{title}</h1>
        <p className="text-muted text-xs">{description}</p>
      </div>
      {children}
    </div>
  );
}
