import type {
  ServiceBlock,
  ServiceClauses,
  ServiceSection,
} from "../lib/service-text";
import { ServicePageLink } from "./service-page-link";

const EMAIL = /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i;
/** The same address inside a sentence; the capture keeps it in split(). */
const EMAIL_IN_TEXT = /([\w.+-]+@[\w-]+(?:\.[\w-]+)*\.[a-z]{2,})/i;

function MailLink({ address }: { address: string }) {
  return (
    <a className="text-link" href={`mailto:${address}`}>
      {address}
    </a>
  );
}

/** Prose with any email address in it made a link, as in the rows. */
function Text({ text }: { text: string }) {
  return text
    .split(EMAIL_IN_TEXT)
    .map((part, index) =>
      index % 2 ? <MailLink key={index} address={part} /> : part,
    );
}

/** A phone number such as "+48 780 030 239". The leading + tells it from
 * the seller's register numbers (NIP, REGON, KRS, BDO). */
const PHONE = /^\+\d[\d ]{6,}\d$/;

function PhoneLink({ number }: { number: string }) {
  return (
    <a className="text-link" href={`tel:${number.replace(/\s+/g, "")}`}>
      {number}
    </a>
  );
}

function Value({ value, pending }: { value: string | null; pending: string }) {
  if (value === null) return <span className="service-pending">{pending}</span>;
  if (EMAIL.test(value)) return <MailLink address={value} />;
  if (PHONE.test(value)) return <PhoneLink number={value} />;
  return value;
}

function Clauses({ clauses }: { clauses: ServiceClauses }) {
  const List = clauses.style === "bullet" ? "ul" : "ol";
  return (
    <List className="service-clauses" data-style={clauses.style}>
      {clauses.items.map((item, index) => (
        <li key={index}>
          <Text text={typeof item === "string" ? item : item.text} />
          {typeof item === "object" && <Clauses clauses={item.clauses} />}
        </li>
      ))}
    </List>
  );
}

function Block({ block, pending }: { block: ServiceBlock; pending: string }) {
  if (typeof block === "string")
    return (
      <p>
        <Text text={block} />
      </p>
    );
  if ("rows" in block)
    return (
      <dl className="service-rows">
        {block.rows.map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>
              <Value value={value} pending={pending} />
            </dd>
          </div>
        ))}
      </dl>
    );
  if ("list" in block)
    return (
      <ul className="service-list">
        {block.list.map((item) => (
          <li key={item}>
            <Text text={item} />
          </li>
        ))}
      </ul>
    );
  if ("steps" in block)
    return (
      <ol className="service-list service-steps">
        {block.steps.map((item) => (
          <li key={item}>
            <Text text={item} />
          </li>
        ))}
      </ol>
    );
  if ("download" in block)
    return (
      <p>
        <a className="text-link" href={block.download.href} download>
          {block.download.label}
        </a>
      </p>
    );
  if ("page" in block) return <ServicePageLink {...block.page} />;
  if ("clauses" in block) return <Clauses clauses={block.clauses} />;
  return <address className="service-address">{block.address}</address>;
}

export function ServiceBlocks({
  blocks,
  pending,
}: {
  blocks: ServiceBlock[];
  pending: string;
}) {
  return blocks.map((block, index) => (
    <Block key={index} block={block} pending={pending} />
  ));
}

export function ServiceSections({
  sections,
  pending,
  heading: Heading = "h3",
}: {
  sections: ServiceSection[];
  pending: string;
  heading?: "h3" | "h4";
}) {
  return sections.map(({ title, blocks }) => (
    <section key={title} className="service-section">
      <Heading>{title}</Heading>
      <ServiceBlocks blocks={blocks} pending={pending} />
    </section>
  ));
}
