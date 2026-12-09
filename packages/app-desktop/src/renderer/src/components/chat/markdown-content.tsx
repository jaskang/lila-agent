import { ExternalLinkIcon, ImageIcon } from "lucide-react";
import {
  Children,
  isValidElement,
  memo,
  useState,
  type ComponentPropsWithoutRef,
  type ReactNode,
} from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import {
  CodeBlock,
  CodeBlockActions,
  CodeBlockContent,
  CodeBlockCopyButton,
  CodeBlockHeader,
  CodeBlockLine,
  CodeBlockTitle,
} from "@/components/ui/code-block";
import { Separator } from "@/components/ui/separator";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useHighlightedCode } from "@/hooks/use-highlighted-code";
import { cn } from "@/lib/utils";

const REMARK_PLUGINS = [remarkGfm];

function extractText(node: ReactNode): string {
  if (typeof node === "string" || typeof node === "number") {
    return String(node);
  }
  if (Array.isArray(node)) {
    return node.map(extractText).join("");
  }
  if (isValidElement<{ children?: ReactNode }>(node)) {
    return extractText(node.props.children);
  }
  return "";
}

function isSafeHref(href: string | undefined): href is string {
  if (!href) return false;
  try {
    const parsed = new URL(href);
    return (
      parsed.protocol === "https:" ||
      parsed.protocol === "http:" ||
      parsed.protocol === "mailto:"
    );
  } catch {
    return false;
  }
}

function openExternalLink(url: string) {
  if (window.lila?.openExternal) {
    void window.lila.openExternal(url);
  } else {
    window.open(url, "_blank", "noopener,noreferrer");
  }
}

/**
 * Safely converts standalone HTML `<img ... src="https://..." />` tags (commonly produced by GitHub
 * drag-and-drop uploads) into standard Markdown image syntax while skipping fenced/inline code.
 */
function preprocessMarkdownHtmlImages(raw: string): string {
  if (!raw.includes("<img")) return raw;
  const segments = raw.split(/(```[\s\S]*?```|`[^`\n]+`)/g);
  return segments
    .map((seg, idx) => {
      if (idx % 2 === 1) return seg;
      return seg.replace(/<img\b([^>]*?)\/?>/gi, (full, attrs: string) => {
        const srcMatch =
          /\bsrc\s*=\s*"([^"]+)"/i.exec(attrs) ??
          /\bsrc\s*=\s*'([^']+)'/i.exec(attrs);
        const src = srcMatch?.[1]?.trim();
        if (!src || !isSafeHref(src)) return full;
        const altMatch =
          /\balt\s*=\s*"([^"]*)"/i.exec(attrs) ??
          /\balt\s*=\s*'([^']*)'/i.exec(attrs);
        const alt = (altMatch?.[1] ?? "image").replace(/[[\]]/g, "").trim() || "image";
        return `\n\n![${alt}](${src})\n\n`;
      });
    })
    .join("");
}

function MarkdownImage({
  src,
  alt,
}: {
  src?: string;
  alt?: string;
}) {
  const [failed, setFailed] = useState(false);

  if (!isSafeHref(src)) {
    return null;
  }

  if (failed) {
    return (
      <button
        type="button"
        onClick={() => openExternalLink(src)}
        className="my-1.5 flex w-fit max-w-full items-center gap-2.5 rounded-xl bg-surface px-3.5 py-2.5 text-left text-xs text-muted-foreground ring-1 ring-border transition-colors hover:bg-muted/70 hover:text-foreground"
      >
        <span className="inline-flex size-8 shrink-0 items-center justify-center rounded-lg bg-background text-muted-foreground ring-1 ring-border">
          <ImageIcon className="size-4" />
        </span>
        <span className="flex min-w-0 flex-col gap-0.5">
          <span className="truncate font-medium text-foreground">
            {alt && alt !== "image" ? alt : "附件图片（需在浏览器中查看）"}
          </span>
          <span className="inline-flex items-center gap-1 text-info-foreground">
            <span>点击在浏览器打开原图</span>
            <ExternalLinkIcon className="size-3" />
          </span>
        </span>
      </button>
    );
  }

  return (
    <a
      href={src}
      target="_blank"
      rel="noopener noreferrer"
      onClick={(e) => {
        if (window.lila?.openExternal) {
          e.preventDefault();
          void window.lila.openExternal(src);
        }
      }}
      title="点击在浏览器查看原图"
      className="my-1.5 inline-block max-w-full overflow-hidden rounded-xl border border-border bg-surface transition-opacity hover:opacity-95"
    >
      <img
        src={src}
        alt={alt || "image"}
        loading="lazy"
        onError={() => setFailed(true)}
        className="block max-h-[380px] max-w-full object-contain"
      />
    </a>
  );
}

function MarkdownCodeBlock({
  code,
  language,
}: {
  code: string;
  language: string;
}) {
  const normalizedCode = code.endsWith("\n") ? code.slice(0, -1) : code;
  const lines = useHighlightedCode(normalizedCode, language);

  return (
    <CodeBlock size="sm" className="my-1 bg-background">
      {language ? (
        <CodeBlockHeader className="bg-surface px-3 py-1.5">
          <CodeBlockTitle className="font-mono text-xs font-normal text-muted-foreground">
            {language}
          </CodeBlockTitle>
          <CodeBlockActions className="static m-0 opacity-100">
            <CodeBlockCopyButton value={normalizedCode} />
          </CodeBlockActions>
        </CodeBlockHeader>
      ) : (
        <CodeBlockActions>
          <CodeBlockCopyButton value={normalizedCode} />
        </CodeBlockActions>
      )}
      <CodeBlockContent className="max-h-[420px] py-2.5 text-xs leading-relaxed">
        {lines.map((line, index) => (
          <CodeBlockLine key={index}>{line}</CodeBlockLine>
        ))}
      </CodeBlockContent>
    </CodeBlock>
  );
}

const MARKDOWN_COMPONENTS: Components = {
  h1: ({ children }) => (
    <h1 className="mt-2 text-base font-semibold tracking-tight text-foreground first:mt-0">
      {children}
    </h1>
  ),
  h2: ({ children }) => (
    <h2 className="mt-2 text-base font-semibold tracking-tight text-foreground first:mt-0">
      {children}
    </h2>
  ),
  h3: ({ children }) => (
    <h3 className="mt-1.5 text-sm font-semibold text-foreground first:mt-0">
      {children}
    </h3>
  ),
  h4: ({ children }) => (
    <h4 className="mt-1 text-sm font-medium text-foreground first:mt-0">
      {children}
    </h4>
  ),
  p: ({ children }) => <p className="leading-[1.75] break-words">{children}</p>,
  strong: ({ children }) => (
    <strong className="font-semibold text-foreground">{children}</strong>
  ),
  em: ({ children }) => <em className="italic">{children}</em>,
  del: ({ children }) => (
    <del className="text-muted-foreground line-through">{children}</del>
  ),
  ul: ({ children }) => (
    <ul className="flex list-disc flex-col gap-1 pl-5 marker:text-muted-foreground">
      {children}
    </ul>
  ),
  ol: ({ children }) => (
    <ol className="flex list-decimal flex-col gap-1 pl-5 marker:text-muted-foreground">
      {children}
    </ol>
  ),
  li: ({ children }) => (
    <li className="leading-[1.7] break-words [&>ol]:mt-1 [&>p]:m-0 [&>ul]:mt-1">
      {children}
    </li>
  ),
  blockquote: ({ children }) => (
    <blockquote className="rounded-r-md border-l-2 border-border bg-surface/70 py-1.5 pr-3 pl-3 text-sm text-muted-foreground [&>p]:m-0">
      {children}
    </blockquote>
  ),
  hr: () => <Separator className="my-1.5" />,
  a: ({ href, children }) => {
    if (!isSafeHref(href)) {
      return <span className="text-foreground">{children}</span>;
    }
    return (
      <a
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        onClick={(e) => {
          if (window.lila?.openExternal) {
            e.preventDefault();
            void window.lila.openExternal(href);
          }
        }}
        className="font-medium text-info-foreground underline decoration-info-foreground/35 underline-offset-3 transition-colors hover:decoration-info-foreground"
      >
        {children}
      </a>
    );
  },
  img: ({ src, alt }) => <MarkdownImage src={src} alt={alt} />,
  code: ({ className, children, ...props }) => (
    <code
      className={cn(
        "rounded-md bg-surface px-1.5 py-0.5 font-mono text-[0.85em] text-foreground break-words",
        className,
      )}
      {...props}
    >
      {children}
    </code>
  ),
  pre: ({ children }) => {
    const firstChild = Children.toArray(children)[0];
    let language = "";
    let code = "";

    if (
      isValidElement<{ className?: string; children?: ReactNode }>(firstChild)
    ) {
      const match = /language-([\w-]+)/.exec(firstChild.props.className ?? "");
      language = match?.[1] ?? "";
      code = extractText(firstChild.props.children);
    } else {
      code = extractText(children);
    }

    return <MarkdownCodeBlock code={code} language={language} />;
  },
  table: ({ children }) => (
    <div className="my-1 overflow-hidden rounded-lg border border-border bg-background">
      <Table className="text-sm">{children}</Table>
    </div>
  ),
  thead: ({ children }) => (
    <TableHeader className="bg-surface">{children}</TableHeader>
  ),
  tbody: ({ children }) => <TableBody>{children}</TableBody>,
  tr: ({ children }) => <TableRow>{children}</TableRow>,
  th: ({ children, style }) => (
    <TableHead
      style={style}
      className="h-9 px-3 py-2 text-xs font-semibold whitespace-normal text-foreground"
    >
      {children}
    </TableHead>
  ),
  td: ({ children, style }) => (
    <TableCell
      style={style}
      className="px-3 py-2 align-top whitespace-normal break-words text-foreground"
    >
      {children}
    </TableCell>
  ),
  input: ({ type, checked, ...props }: ComponentPropsWithoutRef<"input">) => {
    if (type === "checkbox") {
      return (
        <input
          type="checkbox"
          checked={Boolean(checked)}
          disabled
          readOnly
          className="mr-1.5 align-middle accent-primary"
          {...props}
        />
      );
    }
    return <input type={type} {...props} />;
  },
};

export const MarkdownContent = memo(function MarkdownContent({
  content,
  className,
}: {
  content: string;
  className?: string;
}) {
  const normalized = preprocessMarkdownHtmlImages(content);
  return (
    <div
      className={cn(
        "flex min-w-0 select-text flex-col gap-2.5 text-sm leading-[1.75] text-foreground break-words",
        className,
      )}
    >
      <ReactMarkdown
        remarkPlugins={REMARK_PLUGINS}
        components={MARKDOWN_COMPONENTS}
      >
        {normalized}
      </ReactMarkdown>
    </div>
  );
});
