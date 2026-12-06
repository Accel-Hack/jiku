import {
  type CloudServiceCategory,
  type CloudServiceId,
  type CloudServiceProvider,
  cloudServiceCatalog,
} from "@jiku-lang/jiku/cloud-services";
import { isSafeSvgImageHref } from "./image-href";
import { escapeXml, round } from "./svg-primitives";

export { isSafeSvgImageHref } from "./image-href";

const AWS_CATEGORY_COLORS: Record<CloudServiceCategory, string> = {
  compute: "#ED7100",
  network: "#8C4FFF",
  messaging: "#E7157B",
  database: "#3B48CC",
  storage: "#3F8624",
  analytics: "#8C4FFF",
  security: "#DD344C",
  ops: "#E7157B",
  client: "#545B64",
};

const GCP_CATEGORY_COLORS: Record<CloudServiceCategory, string> = {
  compute: "#4285F4",
  network: "#1A73E8",
  messaging: "#0F9D58",
  database: "#1967D2",
  storage: "#0D652D",
  analytics: "#7B1FA2",
  security: "#EA4335",
  ops: "#F9AB00",
  client: "#5F6368",
};

const GENERIC_COLORS: Partial<Record<CloudServiceId, string>> = {
  "generic.browser": "#2563EB",
  "generic.mobile": "#0284C7",
  "generic.api": "#0F766E",
  "generic.queue": "#D91B72",
  "generic.topic": "#7C3AED",
  "generic.dlq": "#DC2626",
  "generic.worker": "#0D9488",
  "generic.batch": "#4F46E5",
  "generic.kafka": "#334155",
  "generic.rabbitmq": "#EA580C",
  "generic.postgres": "#2563EB",
  "generic.redis": "#DC2626",
  "generic.storage": "#15803D",
  "generic.external": "#64748B",
  "generic.vpc": "#475569",
};

export function getCloudServiceColor(service: CloudServiceId): string {
  const meta = cloudServiceCatalog[service];
  if (meta.provider === "aws") return AWS_CATEGORY_COLORS[meta.category];
  if (meta.provider === "gcp") return GCP_CATEGORY_COLORS[meta.category];
  return GENERIC_COLORS[service] ?? "#475569";
}

export function getCloudServiceMeta(service: CloudServiceId): {
  id: CloudServiceId;
  provider: CloudServiceProvider;
  name: string;
  shortLabel: string;
  category: CloudServiceCategory;
  color: string;
} {
  const meta = cloudServiceCatalog[service];
  return {
    id: service,
    ...meta,
    color: getCloudServiceColor(service),
  };
}

/**
 * Pure vector inner glyphs drawn in a 24x24 white-on-brand-badge coordinate space.
 * Zero external requests; safe under strict offline standalone HTML CSP.
 */
function glyphForService(service: CloudServiceId): string {
  switch (service) {
    // Queue / Messaging
    case "aws.sqs":
    case "gcp.tasks":
    case "generic.queue":
      return (
        '<rect x="4" y="7" width="3.5" height="10" rx="1" fill="#fff"/>' +
        '<rect x="9.5" y="7" width="3.5" height="10" rx="1" fill="#fff" opacity="0.9"/>' +
        '<rect x="15" y="7" width="3.5" height="10" rx="1" fill="#fff" opacity="0.72"/>' +
        '<path d="M19.5 12h2M20 9.5l2 2.5-2 2.5" fill="none" stroke="#fff" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>'
      );
    case "aws.sns":
    case "gcp.pubsub":
    case "generic.topic":
      return (
        '<circle cx="6.5" cy="12" r="2.2" fill="#fff"/>' +
        '<circle cx="17.5" cy="6.5" r="2" fill="#fff"/>' +
        '<circle cx="17.5" cy="12" r="2" fill="#fff"/>' +
        '<circle cx="17.5" cy="17.5" r="2" fill="#fff"/>' +
        '<path d="M8.7 11.1L15.5 7.4M8.7 12h6.8M8.7 12.9l6.8 3.7" stroke="#fff" stroke-width="1.5" stroke-linecap="round"/>'
      );
    case "aws.eventbridge":
    case "gcp.eventarc":
      return (
        '<circle cx="12" cy="12" r="3" fill="none" stroke="#fff" stroke-width="1.7"/>' +
        '<path d="M4.5 12h4M15.5 12h4M12 4.5v4M12 15.5v4M6.7 6.7l2.5 2.5M14.8 14.8l2.5 2.5" stroke="#fff" stroke-width="1.5" stroke-linecap="round"/>'
      );
    case "aws.stepfunctions":
    case "gcp.workflows":
      return (
        '<rect x="4.5" y="5" width="5.5" height="4" rx="1" fill="#fff"/>' +
        '<rect x="14" y="10" width="5.5" height="4" rx="1" fill="#fff"/>' +
        '<rect x="4.5" y="15" width="5.5" height="4" rx="1" fill="#fff"/>' +
        '<path d="M10 7h2.2v5H14M12.2 12v5H10" fill="none" stroke="#fff" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>'
      );
    case "generic.dlq":
      return (
        '<path d="M12 5L20 18.5H4L12 5Z" fill="none" stroke="#fff" stroke-width="1.8" stroke-linejoin="round"/>' +
        '<path d="M12 10v3.8" stroke="#fff" stroke-width="1.8" stroke-linecap="round"/>' +
        '<circle cx="12" cy="16.2" r="1.1" fill="#fff"/>'
      );
    case "generic.kafka":
      return (
        '<circle cx="12" cy="12" r="2.6" fill="#fff"/>' +
        '<circle cx="12" cy="5.5" r="1.8" fill="#fff"/>' +
        '<circle cx="18" cy="15.5" r="1.8" fill="#fff"/>' +
        '<circle cx="6" cy="15.5" r="1.8" fill="#fff"/>' +
        '<path d="M12 7.3v2.1M14.2 13.3l2.2 1.3M9.8 13.3l-2.2 1.3" stroke="#fff" stroke-width="1.5"/>'
      );
    case "generic.rabbitmq":
      return (
        '<rect x="5" y="10" width="14" height="9" rx="2" fill="none" stroke="#fff" stroke-width="1.7"/>' +
        '<path d="M7.5 10V5.5M12 10V5.5" stroke="#fff" stroke-width="1.8" stroke-linecap="round"/>' +
        '<circle cx="14.5" cy="14.5" r="1.5" fill="#fff"/>'
      );

    // Compute
    case "aws.lambda":
    case "gcp.functions":
      return '<path d="M7 18.5L11.4 10.4L9.2 6H6.5M11.4 10.4L15.6 18.5H18" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>';
    case "aws.ecs":
    case "aws.eks":
    case "gcp.gke":
    case "gcp.cloudrun":
      return (
        '<polygon points="12,4.5 18.5,8.2 18.5,15.8 12,19.5 5.5,15.8 5.5,8.2" fill="none" stroke="#fff" stroke-width="1.6" stroke-linejoin="round"/>' +
        '<path d="M12 4.5V12m0 0l6.5-3.8M12 12L5.5 8.2M12 12v7.5" stroke="#fff" stroke-width="1.3" opacity="0.88"/>'
      );
    case "aws.ec2":
    case "gcp.gce":
      return (
        '<rect x="7" y="7" width="10" height="10" rx="1.6" fill="none" stroke="#fff" stroke-width="1.7"/>' +
        '<rect x="10" y="10" width="4" height="4" rx="0.6" fill="#fff"/>' +
        '<path d="M9.5 4.5v2.5M14.5 4.5v2.5M9.5 17v2.5M14.5 17v2.5M4.5 9.5h2.5M4.5 14.5h2.5M17 9.5h2.5M17 14.5h2.5" stroke="#fff" stroke-width="1.4" stroke-linecap="round"/>'
      );
    case "generic.worker":
      return (
        '<circle cx="12" cy="12" r="3.4" fill="none" stroke="#fff" stroke-width="1.8"/>' +
        '<path d="M12 4.8v2.2M12 17v2.2M4.8 12h2.2M17 12h2.2M6.9 6.9l1.6 1.6M15.5 15.5l1.6 1.6M17.1 6.9l-1.6 1.6M8.5 15.5l-1.6 1.6" stroke="#fff" stroke-width="1.6" stroke-linecap="round"/>'
      );
    case "generic.batch":
      return (
        '<circle cx="12" cy="12" r="6.8" fill="none" stroke="#fff" stroke-width="1.7"/>' +
        '<path d="M12 8.2V12l2.8 1.8" fill="none" stroke="#fff" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>'
      );
    case "generic.api":
      return '<path d="M8.5 8.5L5 12l3.5 3.5M15.5 8.5L19 12l-3.5 3.5M13.5 6.8l-3 10.4" fill="none" stroke="#fff" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/>';

    // Network / Edge
    case "aws.cloudfront":
    case "gcp.cdn":
    case "aws.route53":
    case "gcp.dns":
      return (
        '<circle cx="12" cy="12" r="7" fill="none" stroke="#fff" stroke-width="1.6"/>' +
        '<ellipse cx="12" cy="12" rx="3.4" ry="7" fill="none" stroke="#fff" stroke-width="1.3"/>' +
        '<path d="M5.5 12h13M6.8 8.5h10.4M6.8 15.5h10.4" stroke="#fff" stroke-width="1.2"/>'
      );
    case "aws.alb":
    case "gcp.lb":
      return (
        '<circle cx="6.5" cy="12" r="2.2" fill="#fff"/>' +
        '<rect x="15.5" y="5.5" width="4" height="3.2" rx="0.8" fill="#fff"/>' +
        '<rect x="15.5" y="10.4" width="4" height="3.2" rx="0.8" fill="#fff"/>' +
        '<rect x="15.5" y="15.3" width="4" height="3.2" rx="0.8" fill="#fff"/>' +
        '<path d="M8.7 12h3.1M11.8 7.1h3.7M11.8 12h3.7M11.8 16.9h3.7M11.8 7.1v9.8" fill="none" stroke="#fff" stroke-width="1.5" stroke-linecap="round"/>'
      );
    case "aws.apigw":
    case "gcp.apigw":
      return (
        '<path d="M5 7v10M19 7v10" stroke="#fff" stroke-width="1.9" stroke-linecap="round"/>' +
        '<path d="M8 12h8M13.2 9.2L16 12l-2.8 2.8" fill="none" stroke="#fff" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/>'
      );
    case "aws.vpc":
    case "gcp.vpc":
    case "generic.vpc":
      return '<path d="M7.5 17h9.2a3.3 3.3 0 0 0 .4-6.5A4.6 4.6 0 0 0 8 9.4 3.4 3.4 0 0 0 7.5 17Z" fill="none" stroke="#fff" stroke-width="1.6" stroke-linejoin="round"/>';

    // Database & Cache
    case "aws.rds":
    case "aws.aurora":
    case "gcp.cloudsql":
    case "gcp.spanner":
    case "generic.postgres":
      return (
        '<ellipse cx="12" cy="7.2" rx="6.2" ry="2.4" fill="none" stroke="#fff" stroke-width="1.6"/>' +
        '<path d="M5.8 7.2v9.6c0 1.3 2.8 2.4 6.2 2.4s6.2-1.1 6.2-2.4V7.2" fill="none" stroke="#fff" stroke-width="1.6"/>' +
        '<path d="M5.8 12c0 1.3 2.8 2.4 6.2 2.4s6.2-1.1 6.2-2.4" fill="none" stroke="#fff" stroke-width="1.3" opacity="0.85"/>'
      );
    case "aws.dynamodb":
    case "gcp.firestore":
      return '<path d="M13.2 4.8L6.8 13h4.5l-1 6.2 6.9-8.2h-4.5l.5-6.2Z" fill="#fff"/>';
    case "aws.elasticache":
    case "gcp.memorystore":
    case "generic.redis":
      return (
        '<polygon points="12,5 19,8.5 12,12 5,8.5" fill="#fff"/>' +
        '<path d="M5 12.2L12 15.7L19 12.2M5 15.6L12 19.1L19 15.6" fill="none" stroke="#fff" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>'
      );

    // Storage
    case "aws.s3":
    case "gcp.gcs":
    case "generic.storage":
      return (
        '<path d="M6.2 7.5h11.6l-1.3 10.6a1.4 1.4 0 0 1-1.4 1.2H8.9a1.4 1.4 0 0 1-1.4-1.2L6.2 7.5Z" fill="none" stroke="#fff" stroke-width="1.6" stroke-linejoin="round"/>' +
        '<path d="M9 7.5c0-1.6 1.3-2.7 3-2.7s3 1.1 3 2.7" fill="none" stroke="#fff" stroke-width="1.6"/>'
      );

    // Analytics
    case "aws.kinesis":
    case "gcp.dataflow":
      return '<path d="M4.5 9c2.5 0 3.5 3 6.5 3s4-3 8.5-3M4.5 15c2.5 0 3.5-3 6.5-3s4 3 8.5 3" fill="none" stroke="#fff" stroke-width="1.7" stroke-linecap="round"/>';
    case "aws.opensearch":
    case "gcp.bigquery":
      return (
        '<circle cx="10.8" cy="10.8" r="5" fill="none" stroke="#fff" stroke-width="1.7"/>' +
        '<path d="M14.7 14.7L19 19" stroke="#fff" stroke-width="1.9" stroke-linecap="round"/>' +
        '<path d="M8.6 12.4v-2.2M10.8 12.4V8.8M13 12.4v-1.4" stroke="#fff" stroke-width="1.5" stroke-linecap="round"/>'
      );

    // Security & Ops
    case "aws.waf":
    case "gcp.armor":
      return (
        '<path d="M12 4.6l6.4 2.5v4.6c0 4-2.7 6.8-6.4 8-3.7-1.2-6.4-4-6.4-8V7.1L12 4.6Z" fill="none" stroke="#fff" stroke-width="1.7" stroke-linejoin="round"/>' +
        '<path d="M9.4 12.1l1.8 1.8 3.6-3.8" fill="none" stroke="#fff" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/>'
      );
    case "aws.cognito":
      return (
        '<circle cx="12" cy="8.6" r="2.8" fill="none" stroke="#fff" stroke-width="1.7"/>' +
        '<path d="M6.5 18.2c.9-2.8 3.1-4.2 5.5-4.2s4.6 1.4 5.5 4.2" fill="none" stroke="#fff" stroke-width="1.7" stroke-linecap="round"/>'
      );
    case "aws.kms":
      return (
        '<circle cx="9.2" cy="12" r="3.2" fill="none" stroke="#fff" stroke-width="1.7"/>' +
        '<path d="M12.4 12H19M16.5 12v2.4M18.6 12v1.8" stroke="#fff" stroke-width="1.7" stroke-linecap="round"/>'
      );
    case "aws.cloudwatch":
      return (
        '<path d="M4.5 12c2-3.4 4.6-5 7.5-5s5.5 1.6 7.5 5c-2 3.4-4.6 5-7.5 5s-5.5-1.6-7.5-5Z" fill="none" stroke="#fff" stroke-width="1.6"/>' +
        '<circle cx="12" cy="12" r="2.2" fill="#fff"/>'
      );

    // Clients / External
    case "generic.browser":
      return (
        '<rect x="4.8" y="6" width="14.4" height="12" rx="1.8" fill="none" stroke="#fff" stroke-width="1.6"/>' +
        '<path d="M4.8 9.6h14.4" stroke="#fff" stroke-width="1.4"/>' +
        '<circle cx="7.4" cy="7.8" r="0.7" fill="#fff"/>' +
        '<circle cx="9.6" cy="7.8" r="0.7" fill="#fff"/>'
      );
    case "generic.mobile":
      return (
        '<rect x="7.8" y="4.8" width="8.4" height="14.4" rx="1.8" fill="none" stroke="#fff" stroke-width="1.6"/>' +
        '<circle cx="12" cy="16.4" r="0.9" fill="#fff"/>'
      );
    case "generic.external":
      return (
        '<path d="M14 5.5h4.5V10M18.2 5.8L11.5 12.5" fill="none" stroke="#fff" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/>' +
        '<path d="M16.5 13.5v4a1.5 1.5 0 0 1-1.5 1.5H7a1.5 1.5 0 0 1-1.5-1.5V9.5A1.5 1.5 0 0 1 7 8h4" fill="none" stroke="#fff" stroke-width="1.6" stroke-linecap="round"/>'
      );
  }
}

export function renderCloudServiceSvgIcon(options: {
  service: CloudServiceId;
  x: number;
  y: number;
  size?: number;
}): string {
  const { service, x, y, size = 24 } = options;
  const color = getCloudServiceColor(service);
  const scale = size / 24;
  return (
    `<g transform="translate(${round(x)} ${round(y)}) scale(${round(scale * 100) / 100})" data-service-icon="${escapeXml(service)}">` +
    `<rect x="0" y="0" width="24" height="24" rx="5.5" fill="${color}" />` +
    glyphForService(service) +
    `</g>`
  );
}

export function renderCustomAssetSvgIcon(options: {
  href: string;
  x: number;
  y: number;
  size?: number;
  clipId: string;
  defsOut: string[];
}): string {
  const { href, x, y, size = 24, clipId, defsOut } = options;
  if (!isSafeSvgImageHref(href)) return "";
  const rx = round(size * 0.22);
  defsOut.push(
    `<clipPath id="${clipId}"><rect x="${round(x)}" y="${round(y)}" width="${round(size)}" height="${round(size)}" rx="${rx}" /></clipPath>`,
  );
  return (
    `<g data-custom-asset-icon="true">` +
    `<rect x="${round(x)}" y="${round(y)}" width="${round(size)}" height="${round(size)}" rx="${rx}" fill="#ffffff" stroke="#cbd5e1" stroke-width="0.9" />` +
    `<image href="${escapeXml(href.trim())}" x="${round(x)}" y="${round(y)}" width="${round(size)}" height="${round(size)}" preserveAspectRatio="xMidYMid slice" clip-path="url(#${clipId})" />` +
    `</g>`
  );
}
