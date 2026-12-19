/** Путь к папке моноширинным: переносы — после разделителей пути, а не посреди имени папки. */
export function PathText({ path }: { path: string }) {
  return (
    <p className="font-mono text-caption leading-relaxed [overflow-wrap:anywhere] text-fg-2 select-text">
      {path.split(/(?<=[\\/])/).map((part, index) => (
        <span key={index}>
          {index > 0 && <wbr />}
          {part}
        </span>
      ))}
    </p>
  );
}
