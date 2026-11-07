INSERT INTO "license_templates" ("key", "name", "version", "summary", "status")
VALUES (
  'standard-research-v1',
  'Standard research license',
  '1.0',
  'Non-exclusive license for AI training and research use on listed assets. Attribution required unless waived in writing.',
  'active'
)
ON CONFLICT ("key") DO NOTHING;
