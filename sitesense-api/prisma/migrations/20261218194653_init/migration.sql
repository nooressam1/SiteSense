-- CreateTable
CREATE TABLE "account" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "email" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "account_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "audit" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "account_id" UUID,
    "root_url" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "settings" JSONB NOT NULL DEFAULT '{}',
    "scores" JSONB,
    "error" TEXT,
    "keep" BOOLEAN NOT NULL DEFAULT false,
    "expires_at" TIMESTAMPTZ(6),
    "expiry_notified_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "started_at" TIMESTAMPTZ(6),
    "finished_at" TIMESTAMPTZ(6),

    CONSTRAINT "audit_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "audit_page" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "audit_id" UUID NOT NULL,
    "url" TEXT NOT NULL,
    "redirected_to" TEXT,
    "depth" INTEGER NOT NULL,
    "inlinks" INTEGER NOT NULL DEFAULT 0,
    "template_key" TEXT,
    "http_status" INTEGER,
    "content_type" TEXT,
    "title" TEXT,
    "status" TEXT NOT NULL,
    "error" TEXT,
    "screenshot_key" TEXT,
    "lighthouse_selected" BOOLEAN NOT NULL DEFAULT false,
    "selection_reason" TEXT,
    "selection_score" INTEGER,

    CONSTRAINT "audit_page_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lighthouse_run" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "audit_page_id" UUID NOT NULL,
    "form_factor" TEXT NOT NULL DEFAULT 'mobile',
    "status" TEXT NOT NULL,
    "error" TEXT,
    "performance_score" INTEGER,
    "lcp_ms" INTEGER,
    "fcp_ms" INTEGER,
    "tbt_ms" INTEGER,
    "cls" DECIMAL(6,3),
    "speed_index_ms" INTEGER,
    "duration_ms" INTEGER,
    "extra" JSONB,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "lighthouse_run_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "finding_group" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "audit_id" UUID NOT NULL,
    "source" TEXT NOT NULL,
    "rule_id" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "severity" TEXT NOT NULL,
    "help" TEXT,
    "help_url" TEXT,
    "occurrence_count" INTEGER NOT NULL,
    "pages_affected" INTEGER NOT NULL,
    "priority_score" DECIMAL(65,30),
    "explanation" TEXT,
    "suggested_fix" TEXT,
    "user_impact" TEXT,
    "llm_model" TEXT,

    CONSTRAINT "finding_group_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "audit_finding" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "audit_id" UUID NOT NULL,
    "audit_page_id" UUID,
    "is_sitewide" BOOLEAN NOT NULL DEFAULT false,
    "group_id" UUID,
    "source" TEXT NOT NULL,
    "rule_id" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "severity" TEXT NOT NULL,
    "selector" TEXT,
    "html_snippet" TEXT,
    "evidence" JSONB,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "audit_finding_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "account_email_key" ON "account"("email");

-- CreateIndex
CREATE INDEX "audit_page_audit_id_idx" ON "audit_page"("audit_id");

-- CreateIndex
CREATE UNIQUE INDEX "audit_page_audit_id_url_key" ON "audit_page"("audit_id", "url");

-- CreateIndex
CREATE INDEX "lighthouse_run_audit_page_id_idx" ON "lighthouse_run"("audit_page_id");

-- CreateIndex
CREATE UNIQUE INDEX "finding_group_audit_id_source_rule_id_key" ON "finding_group"("audit_id", "source", "rule_id");

-- CreateIndex
CREATE INDEX "audit_finding_audit_id_rule_id_idx" ON "audit_finding"("audit_id", "rule_id");

-- CreateIndex
CREATE INDEX "audit_finding_audit_page_id_idx" ON "audit_finding"("audit_page_id");

-- AddForeignKey
ALTER TABLE "audit" ADD CONSTRAINT "audit_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "account"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "audit_page" ADD CONSTRAINT "audit_page_audit_id_fkey" FOREIGN KEY ("audit_id") REFERENCES "audit"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lighthouse_run" ADD CONSTRAINT "lighthouse_run_audit_page_id_fkey" FOREIGN KEY ("audit_page_id") REFERENCES "audit_page"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "finding_group" ADD CONSTRAINT "finding_group_audit_id_fkey" FOREIGN KEY ("audit_id") REFERENCES "audit"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "audit_finding" ADD CONSTRAINT "audit_finding_audit_id_fkey" FOREIGN KEY ("audit_id") REFERENCES "audit"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "audit_finding" ADD CONSTRAINT "audit_finding_audit_page_id_fkey" FOREIGN KEY ("audit_page_id") REFERENCES "audit_page"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "audit_finding" ADD CONSTRAINT "audit_finding_group_id_fkey" FOREIGN KEY ("group_id") REFERENCES "finding_group"("id") ON DELETE SET NULL ON UPDATE CASCADE;
