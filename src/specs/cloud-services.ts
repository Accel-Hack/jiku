export type CloudServiceProvider = "aws" | "gcp" | "generic";

export type CloudServiceCategory =
  | "network"
  | "compute"
  | "messaging"
  | "database"
  | "storage"
  | "analytics"
  | "security"
  | "ops"
  | "client";

export type CloudServiceMeta = {
  readonly provider: CloudServiceProvider;
  readonly name: string;
  readonly shortLabel: string;
  readonly category: CloudServiceCategory;
};

export const cloudServiceCatalog = {
  // AWS (24)
  "aws.cloudfront": {
    provider: "aws",
    name: "Amazon CloudFront",
    shortLabel: "CloudFront",
    category: "network",
  },
  "aws.route53": {
    provider: "aws",
    name: "Amazon Route 53",
    shortLabel: "Route 53",
    category: "network",
  },
  "aws.waf": {
    provider: "aws",
    name: "AWS WAF",
    shortLabel: "WAF",
    category: "security",
  },
  "aws.alb": {
    provider: "aws",
    name: "Application Load Balancer",
    shortLabel: "ALB",
    category: "network",
  },
  "aws.apigw": {
    provider: "aws",
    name: "Amazon API Gateway",
    shortLabel: "API Gateway",
    category: "network",
  },
  "aws.ecs": {
    provider: "aws",
    name: "Amazon ECS",
    shortLabel: "ECS",
    category: "compute",
  },
  "aws.eks": {
    provider: "aws",
    name: "Amazon EKS",
    shortLabel: "EKS",
    category: "compute",
  },
  "aws.lambda": {
    provider: "aws",
    name: "AWS Lambda",
    shortLabel: "Lambda",
    category: "compute",
  },
  "aws.ec2": {
    provider: "aws",
    name: "Amazon EC2",
    shortLabel: "EC2",
    category: "compute",
  },
  "aws.sqs": {
    provider: "aws",
    name: "Amazon SQS",
    shortLabel: "SQS",
    category: "messaging",
  },
  "aws.sns": {
    provider: "aws",
    name: "Amazon SNS",
    shortLabel: "SNS",
    category: "messaging",
  },
  "aws.eventbridge": {
    provider: "aws",
    name: "Amazon EventBridge",
    shortLabel: "EventBridge",
    category: "messaging",
  },
  "aws.stepfunctions": {
    provider: "aws",
    name: "AWS Step Functions",
    shortLabel: "Step Functions",
    category: "messaging",
  },
  "aws.kinesis": {
    provider: "aws",
    name: "Amazon Kinesis",
    shortLabel: "Kinesis",
    category: "analytics",
  },
  "aws.rds": {
    provider: "aws",
    name: "Amazon RDS",
    shortLabel: "RDS",
    category: "database",
  },
  "aws.aurora": {
    provider: "aws",
    name: "Amazon Aurora",
    shortLabel: "Aurora",
    category: "database",
  },
  "aws.dynamodb": {
    provider: "aws",
    name: "Amazon DynamoDB",
    shortLabel: "DynamoDB",
    category: "database",
  },
  "aws.elasticache": {
    provider: "aws",
    name: "Amazon ElastiCache",
    shortLabel: "ElastiCache",
    category: "database",
  },
  "aws.s3": {
    provider: "aws",
    name: "Amazon S3",
    shortLabel: "S3",
    category: "storage",
  },
  "aws.opensearch": {
    provider: "aws",
    name: "Amazon OpenSearch",
    shortLabel: "OpenSearch",
    category: "analytics",
  },
  "aws.cognito": {
    provider: "aws",
    name: "Amazon Cognito",
    shortLabel: "Cognito",
    category: "security",
  },
  "aws.kms": {
    provider: "aws",
    name: "AWS KMS",
    shortLabel: "KMS",
    category: "security",
  },
  "aws.cloudwatch": {
    provider: "aws",
    name: "Amazon CloudWatch",
    shortLabel: "CloudWatch",
    category: "ops",
  },
  "aws.vpc": {
    provider: "aws",
    name: "Amazon VPC",
    shortLabel: "VPC",
    category: "network",
  },

  // GCP (21)
  "gcp.cdn": {
    provider: "gcp",
    name: "Cloud CDN",
    shortLabel: "Cloud CDN",
    category: "network",
  },
  "gcp.dns": {
    provider: "gcp",
    name: "Cloud DNS",
    shortLabel: "Cloud DNS",
    category: "network",
  },
  "gcp.armor": {
    provider: "gcp",
    name: "Cloud Armor",
    shortLabel: "Cloud Armor",
    category: "security",
  },
  "gcp.lb": {
    provider: "gcp",
    name: "Cloud Load Balancing",
    shortLabel: "Cloud LB",
    category: "network",
  },
  "gcp.apigw": {
    provider: "gcp",
    name: "API Gateway (GCP)",
    shortLabel: "API Gateway",
    category: "network",
  },
  "gcp.cloudrun": {
    provider: "gcp",
    name: "Cloud Run",
    shortLabel: "Cloud Run",
    category: "compute",
  },
  "gcp.gke": {
    provider: "gcp",
    name: "Google Kubernetes Engine",
    shortLabel: "GKE",
    category: "compute",
  },
  "gcp.functions": {
    provider: "gcp",
    name: "Cloud Run functions",
    shortLabel: "Cloud Functions",
    category: "compute",
  },
  "gcp.gce": {
    provider: "gcp",
    name: "Compute Engine",
    shortLabel: "GCE",
    category: "compute",
  },
  "gcp.pubsub": {
    provider: "gcp",
    name: "Cloud Pub/Sub",
    shortLabel: "Pub/Sub",
    category: "messaging",
  },
  "gcp.tasks": {
    provider: "gcp",
    name: "Cloud Tasks",
    shortLabel: "Cloud Tasks",
    category: "messaging",
  },
  "gcp.eventarc": {
    provider: "gcp",
    name: "Eventarc",
    shortLabel: "Eventarc",
    category: "messaging",
  },
  "gcp.workflows": {
    provider: "gcp",
    name: "Workflows",
    shortLabel: "Workflows",
    category: "messaging",
  },
  "gcp.dataflow": {
    provider: "gcp",
    name: "Dataflow",
    shortLabel: "Dataflow",
    category: "analytics",
  },
  "gcp.cloudsql": {
    provider: "gcp",
    name: "Cloud SQL",
    shortLabel: "Cloud SQL",
    category: "database",
  },
  "gcp.spanner": {
    provider: "gcp",
    name: "Cloud Spanner",
    shortLabel: "Spanner",
    category: "database",
  },
  "gcp.firestore": {
    provider: "gcp",
    name: "Firestore",
    shortLabel: "Firestore",
    category: "database",
  },
  "gcp.memorystore": {
    provider: "gcp",
    name: "Memorystore",
    shortLabel: "Memorystore",
    category: "database",
  },
  "gcp.gcs": {
    provider: "gcp",
    name: "Cloud Storage",
    shortLabel: "GCS",
    category: "storage",
  },
  "gcp.bigquery": {
    provider: "gcp",
    name: "BigQuery",
    shortLabel: "BigQuery",
    category: "analytics",
  },
  "gcp.vpc": {
    provider: "gcp",
    name: "Google Cloud VPC",
    shortLabel: "VPC",
    category: "network",
  },

  // Generic / OSS / Queue (15)
  "generic.browser": {
    provider: "generic",
    name: "Web ブラウザ",
    shortLabel: "Browser",
    category: "client",
  },
  "generic.mobile": {
    provider: "generic",
    name: "モバイルアプリ",
    shortLabel: "Mobile",
    category: "client",
  },
  "generic.api": {
    provider: "generic",
    name: "API サーバー",
    shortLabel: "API",
    category: "compute",
  },
  "generic.queue": {
    provider: "generic",
    name: "メッセージキュー",
    shortLabel: "Queue",
    category: "messaging",
  },
  "generic.topic": {
    provider: "generic",
    name: "Pub/Sub トピック",
    shortLabel: "Topic",
    category: "messaging",
  },
  "generic.dlq": {
    provider: "generic",
    name: "Dead Letter Queue",
    shortLabel: "DLQ",
    category: "messaging",
  },
  "generic.worker": {
    provider: "generic",
    name: "非同期ワーカー",
    shortLabel: "Worker",
    category: "compute",
  },
  "generic.batch": {
    provider: "generic",
    name: "バッチジョブ",
    shortLabel: "Batch",
    category: "compute",
  },
  "generic.kafka": {
    provider: "generic",
    name: "Apache Kafka",
    shortLabel: "Kafka",
    category: "messaging",
  },
  "generic.rabbitmq": {
    provider: "generic",
    name: "RabbitMQ",
    shortLabel: "RabbitMQ",
    category: "messaging",
  },
  "generic.postgres": {
    provider: "generic",
    name: "PostgreSQL",
    shortLabel: "PostgreSQL",
    category: "database",
  },
  "generic.redis": {
    provider: "generic",
    name: "Redis",
    shortLabel: "Redis",
    category: "database",
  },
  "generic.storage": {
    provider: "generic",
    name: "オブジェクトストレージ",
    shortLabel: "Storage",
    category: "storage",
  },
  "generic.external": {
    provider: "generic",
    name: "外部サービス",
    shortLabel: "External",
    category: "client",
  },
  "generic.vpc": {
    provider: "generic",
    name: "ネットワーク境界",
    shortLabel: "Network",
    category: "network",
  },
} as const satisfies Record<string, CloudServiceMeta>;

export type CloudServiceId = keyof typeof cloudServiceCatalog;

export const cloudServiceIds = Object.keys(cloudServiceCatalog) as [
  CloudServiceId,
  ...CloudServiceId[],
];

export const infraNodeKinds = [
  "service",
  "compute",
  "queue",
  "topic",
  "dlq",
  "database",
  "cache",
  "storage",
  "gateway",
  "worker",
  "batch",
  "external",
  "network",
] as const;
export type InfraNodeKind = (typeof infraNodeKinds)[number];

export const infraNodeKindLabels = {
  service: "サービス",
  compute: "コンピュート",
  queue: "キュー",
  topic: "トピック",
  dlq: "DLQ",
  database: "データベース",
  cache: "キャッシュ",
  storage: "ストレージ",
  gateway: "ゲートウェイ",
  worker: "ワーカー",
  batch: "バッチ",
  external: "外部連携",
  network: "ネットワーク",
} as const satisfies Record<InfraNodeKind, string>;

export const connectionTransports = ["sync", "async", "event", "dlq"] as const;
export type ConnectionTransport = (typeof connectionTransports)[number];

export const connectionTransportLabels = {
  sync: "同期通信",
  async: "非同期キュー",
  event: "イベント配信",
  dlq: "DLQ / 再試行超過",
} as const satisfies Record<ConnectionTransport, string>;

export const jobKinds = ["batch", "queue", "worker", "event", "dlq"] as const;
export type JobKind = (typeof jobKinds)[number];

export const jobKindLabels = {
  batch: "バッチ",
  queue: "キュー",
  worker: "ワーカー",
  event: "イベント",
  dlq: "DLQ",
} as const satisfies Record<JobKind, string>;

export const tableScopeLabels = {
  local: "グループテーブル",
  shared: "共通マスタ",
} as const satisfies Record<"local" | "shared", string>;
