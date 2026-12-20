/// <reference path="../pb_data/types.d.ts" />

migrate((app) => {
  // 1. Configure application settings & rate limiting (P1-S16)
  const settings = app.settings();
  settings.meta.appName = "PrésenceQR";
  settings.logs.maxDays = 30;
  settings.logs.logAuthId = true;
  settings.logs.logIP = true;
  settings.rateLimits.enabled = true;
  settings.rateLimits.rules = [
    {
      label: "POST /api/collections/users/auth-with-password",
      audience: "",
      duration: 60,
      maxRequests: 200,
    },
    {
      label: "POST /api/presence/resolve-code",
      audience: "",
      duration: 60,
      maxRequests: 10,
    },
    {
      label: "POST /api/presence/checkin",
      audience: "",
      duration: 60,
      maxRequests: 250,
    },
  ];
  app.save(settings);

  // 2. Groups collection
  const groups = new Collection({
    name: "groups",
    type: "base",
    listRule: '@request.auth.id != "" && @request.auth.active = true',
    viewRule: '@request.auth.id != "" && @request.auth.active = true',
    createRule: '@request.auth.active = true && @request.auth.role = "admin"',
    updateRule: '@request.auth.active = true && @request.auth.role = "admin"',
    deleteRule: null,
    fields: [
      {
        name: "code",
        type: "text",
        required: true,
        min: 2,
        max: 40,
      },
      {
        name: "label",
        type: "text",
        required: true,
        min: 2,
        max: 120,
      },
      {
        name: "active",
        type: "bool",
      },
      {
        name: "created",
        type: "autodate",
        onCreate: true,
        onUpdate: false,
      },
      {
        name: "updated",
        type: "autodate",
        onCreate: true,
        onUpdate: true,
      },
    ],
    indexes: [
      "CREATE UNIQUE INDEX idx_groups_code ON groups (code)",
    ],
  });
  app.save(groups);

  // 3. Configure users auth collection (P1-F01..F05, P1-S01, P1-S06, P1-S15, P1-S17)
  const users = app.findCollectionByNameOrId("users");
  users.authRule = "active = true";
  users.listRule = 'id = @request.auth.id || (@request.auth.active = true && @request.auth.role = "admin")';
  users.viewRule = '(id = @request.auth.id && active = true) || (@request.auth.active = true && @request.auth.role = "admin")';
  users.createRule = null; // Public registration strictly disabled (P1-F02, P1-S15)
  users.updateRule = '@request.auth.active = true && @request.auth.role = "admin"';
  users.deleteRule = null;
  users.oauth2.enabled = false;
  users.otp.enabled = false;

  // Enforce minimum password length 8 (P1-S17)
  const passwordField = users.fields.getByName("password");
  if (passwordField) {
    passwordField.min = 8;
  }

  users.fields.add(new SelectField({
    name: "role",
    required: true,
    maxSelect: 1,
    values: ["student", "teacher", "admin"],
  }));
  users.fields.add(new RelationField({
    name: "group",
    collectionId: groups.id,
    maxSelect: 1,
    required: false,
  }));
  users.fields.add(new BoolField({
    name: "active",
  }));
  users.fields.add(new BoolField({
    name: "mustChangePassword",
  }));
  users.fields.add(new BoolField({
    name: "removedFromList",
  }));
  app.save(users);

  // 4. Modules collection
  const modules = new Collection({
    name: "modules",
    type: "base",
    listRule: '@request.auth.id != "" && @request.auth.active = true',
    viewRule: '@request.auth.id != "" && @request.auth.active = true',
    createRule: '@request.auth.active = true && @request.auth.role = "admin"',
    updateRule: '@request.auth.active = true && @request.auth.role = "admin"',
    deleteRule: null,
    fields: [
      {
        name: "code",
        type: "text",
        required: true,
        min: 2,
        max: 40,
      },
      {
        name: "label",
        type: "text",
        required: true,
        min: 2,
        max: 150,
      },
      {
        name: "semester",
        type: "text",
        max: 30,
      },
      {
        name: "active",
        type: "bool",
      },
      {
        name: "created",
        type: "autodate",
        onCreate: true,
        onUpdate: false,
      },
      {
        name: "updated",
        type: "autodate",
        onCreate: true,
        onUpdate: true,
      },
    ],
    indexes: [
      "CREATE UNIQUE INDEX idx_modules_code ON modules (code)",
    ],
  });
  app.save(modules);

  // 5. Teacher-Modules attachment collection (P1-F23, P1-S11)
  const teacherModules = new Collection({
    name: "teacher_modules",
    type: "base",
    listRule: '@request.auth.active = true && (@request.auth.role = "admin" || (@request.auth.role = "teacher" && teacher = @request.auth.id))',
    viewRule: '@request.auth.active = true && (@request.auth.role = "admin" || (@request.auth.role = "teacher" && teacher = @request.auth.id))',
    createRule: '@request.auth.active = true && @request.auth.role = "admin"',
    updateRule: '@request.auth.active = true && @request.auth.role = "admin"',
    deleteRule: '@request.auth.active = true && @request.auth.role = "admin"',
    fields: [
      {
        name: "teacher",
        type: "relation",
        collectionId: users.id,
        maxSelect: 1,
        required: true,
      },
      {
        name: "module",
        type: "relation",
        collectionId: modules.id,
        maxSelect: 1,
        required: true,
      },
      {
        name: "created",
        type: "autodate",
        onCreate: true,
        onUpdate: false,
      },
    ],
    indexes: [
      "CREATE UNIQUE INDEX idx_teacher_modules_pair ON teacher_modules (teacher, module)",
    ],
  });
  app.save(teacherModules);

  // 6. Sessions collection (P1-F06, P1-F07, P1-F27, P1-F28, P1-S05, P1-S11)
  const sessions = new Collection({
    name: "sessions",
    type: "base",
    listRule: '@request.auth.active = true && (@request.auth.role = "admin" || (@request.auth.role = "teacher" && teacher = @request.auth.id) || (@request.auth.role = "student" && group = @request.auth.group))',
    viewRule: '@request.auth.active = true && (@request.auth.role = "admin" || (@request.auth.role = "teacher" && teacher = @request.auth.id) || (@request.auth.role = "student" && group = @request.auth.group))',
    createRule: '@request.auth.active = true && @request.auth.role = "teacher" && teacher = @request.auth.id',
    updateRule: '@request.auth.active = true && @request.auth.role = "teacher" && teacher = @request.auth.id',
    deleteRule: null,
    fields: [
      {
        name: "module",
        type: "relation",
        collectionId: modules.id,
        maxSelect: 1,
        required: true,
      },
      {
        name: "group",
        type: "relation",
        collectionId: groups.id,
        maxSelect: 1,
        required: true,
      },
      {
        name: "teacher",
        type: "relation",
        collectionId: users.id,
        maxSelect: 1,
        required: true,
      },
      {
        name: "title",
        type: "text",
        required: true,
        min: 2,
        max: 160,
      },
      {
        name: "startTime",
        type: "date",
        required: true,
      },
      {
        name: "endTime",
        type: "date",
        required: true,
      },
      {
        name: "graceMinutes",
        type: "number",
        min: 0,
        max: 60,
      },
      {
        name: "lateThresholdMinutes",
        type: "number",
        min: 0,
        max: 180,
      },
      {
        name: "status",
        type: "select",
        required: true,
        maxSelect: 1,
        values: ["planned", "open", "closed"],
      },
      {
        name: "isMakeup",
        type: "bool",
      },
      {
        name: "targetStudents",
        type: "relation",
        collectionId: users.id,
        maxSelect: 300,
        required: false,
      },
      {
        name: "openedAt",
        type: "date",
      },
      {
        name: "closedAt",
        type: "date",
      },
      {
        name: "created",
        type: "autodate",
        onCreate: true,
        onUpdate: false,
      },
      {
        name: "updated",
        type: "autodate",
        onCreate: true,
        onUpdate: true,
      },
    ],
    indexes: [
      "CREATE INDEX idx_sessions_teacher ON sessions (teacher)",
      "CREATE INDEX idx_sessions_module_group ON sessions (module, group)",
    ],
  });
  app.save(sessions);

  // Add self-referential parentSession field after sessions has an id (P1-F28)
  sessions.fields.add(new RelationField({
    name: "parentSession",
    collectionId: sessions.id,
    maxSelect: 1,
    required: false,
  }));
  app.save(sessions);

  // 7. QR tokens collection - strictly inaccessible to any client API (P1-S08)
  const qrTokens = new Collection({
    name: "qr_tokens",
    type: "base",
    listRule: null,
    viewRule: null,
    createRule: null,
    updateRule: null,
    deleteRule: null,
    fields: [
      {
        name: "session",
        type: "relation",
        collectionId: sessions.id,
        maxSelect: 1,
        required: true,
      },
      {
        name: "tokenHash",
        type: "text",
        required: true,
      },
      {
        name: "shortCode",
        type: "text",
        required: true,
      },
      {
        name: "expiresAt",
        type: "date",
        required: true,
      },
      {
        name: "rotatedAt",
        type: "date",
        required: true,
      },
      {
        name: "created",
        type: "autodate",
        onCreate: true,
        onUpdate: false,
      },
    ],
    indexes: [
      "CREATE INDEX idx_qr_tokens_session ON qr_tokens (session)",
      "CREATE INDEX idx_qr_tokens_shortcode ON qr_tokens (shortCode)",
    ],
  });
  app.save(qrTokens);

  // 8. Attendance collection (P1-S02, P1-S03, P1-S04, P1-S07)
  const attendance = new Collection({
    name: "attendance",
    type: "base",
    listRule: '@request.auth.active = true && ((@request.auth.role = "student" && student = @request.auth.id) || (@request.auth.role = "teacher" && session.teacher = @request.auth.id) || @request.auth.role = "admin")',
    viewRule: '@request.auth.active = true && ((@request.auth.role = "student" && student = @request.auth.id) || (@request.auth.role = "teacher" && session.teacher = @request.auth.id) || @request.auth.role = "admin")',
    createRule: null, // All checkins go through validated server endpoints
    updateRule: null, // Immutable for students; teachers use audited endpoints
    deleteRule: null,
    fields: [
      {
        name: "session",
        type: "relation",
        collectionId: sessions.id,
        maxSelect: 1,
        required: true,
      },
      {
        name: "student",
        type: "relation",
        collectionId: users.id,
        maxSelect: 1,
        required: true,
      },
      {
        name: "checkedAt",
        type: "date",
        required: true,
      },
      {
        name: "method",
        type: "select",
        required: true,
        maxSelect: 1,
        values: ["qr", "code", "manual"],
      },
      {
        name: "status",
        type: "select",
        required: true,
        maxSelect: 1,
        values: ["present", "late"],
      },
      {
        name: "markedBy",
        type: "relation",
        collectionId: users.id,
        maxSelect: 1,
      },
      {
        name: "clientIp",
        type: "text",
      },
      {
        name: "userAgentHash",
        type: "text",
      },
      {
        name: "created",
        type: "autodate",
        onCreate: true,
        onUpdate: false,
      },
      {
        name: "updated",
        type: "autodate",
        onCreate: true,
        onUpdate: true,
      },
    ],
    indexes: [
      "CREATE UNIQUE INDEX idx_attendance_session_student ON attendance (session, student)",
      "CREATE INDEX idx_attendance_student ON attendance (student)",
    ],
  });
  app.save(attendance);

  // 9. Absence justifications collection (P1-F24, RC-30)
  const absenceJustifications = new Collection({
    name: "absence_justifications",
    type: "base",
    listRule: '@request.auth.active = true && ((@request.auth.role = "student" && student = @request.auth.id) || (@request.auth.role = "teacher" && session.teacher = @request.auth.id) || @request.auth.role = "admin")',
    viewRule: '@request.auth.active = true && ((@request.auth.role = "student" && student = @request.auth.id) || (@request.auth.role = "teacher" && session.teacher = @request.auth.id) || @request.auth.role = "admin")',
    createRule: null, // Validated server endpoint
    updateRule: null, // Teacher decision via audited server endpoint
    deleteRule: null,
    fields: [
      {
        name: "session",
        type: "relation",
        collectionId: sessions.id,
        maxSelect: 1,
        required: true,
      },
      {
        name: "student",
        type: "relation",
        collectionId: users.id,
        maxSelect: 1,
        required: true,
      },
      {
        name: "reason",
        type: "text",
        required: true,
        min: 3,
        max: 2000,
      },
      {
        name: "status",
        type: "select",
        required: true,
        maxSelect: 1,
        values: ["pending", "accepted", "rejected"],
      },
      {
        name: "teacherComment",
        type: "text",
        max: 1000,
      },
      {
        name: "decidedBy",
        type: "relation",
        collectionId: users.id,
        maxSelect: 1,
      },
      {
        name: "decidedAt",
        type: "date",
      },
      {
        name: "created",
        type: "autodate",
        onCreate: true,
        onUpdate: false,
      },
      {
        name: "updated",
        type: "autodate",
        onCreate: true,
        onUpdate: true,
      },
    ],
    indexes: [
      "CREATE UNIQUE INDEX idx_justif_session_student ON absence_justifications (session, student)",
    ],
  });
  app.save(absenceJustifications);

  // 10. Audit events collection - strictly append-only from API (P1-F25, P1-S12)
  const auditEvents = new Collection({
    name: "audit_events",
    type: "base",
    listRule: '@request.auth.active = true && @request.auth.role = "admin"',
    viewRule: '@request.auth.active = true && @request.auth.role = "admin"',
    createRule: null,
    updateRule: null,
    deleteRule: null,
    fields: [
      {
        name: "actor",
        type: "relation",
        collectionId: users.id,
        maxSelect: 1,
      },
      {
        name: "actorEmail",
        type: "text",
      },
      {
        name: "action",
        type: "text",
        required: true,
      },
      {
        name: "targetCollection",
        type: "text",
        required: true,
      },
      {
        name: "targetId",
        type: "text",
        required: true,
      },
      {
        name: "beforeJson",
        type: "json",
      },
      {
        name: "afterJson",
        type: "json",
      },
      {
        name: "occurredAt",
        type: "date",
        required: true,
      },
      {
        name: "created",
        type: "autodate",
        onCreate: true,
        onUpdate: false,
      },
    ],
    indexes: [
      "CREATE INDEX idx_audit_occurred ON audit_events (occurredAt)",
    ],
  });
  app.save(auditEvents);

  // 11. Rate limit buckets collection for deterministic per-IP/key sliding limits (P1-S16, RC-22)
  const rateBuckets = new Collection({
    name: "rate_buckets",
    type: "base",
    listRule: null,
    viewRule: null,
    createRule: null,
    updateRule: null,
    deleteRule: null,
    fields: [
      {
        name: "bucketKey",
        type: "text",
        required: true,
      },
      {
        name: "count",
        type: "number",
      },
      {
        name: "windowStart",
        type: "date",
        required: true,
      },
    ],
    indexes: [
      "CREATE UNIQUE INDEX idx_rate_buckets_key ON rate_buckets (bucketKey)",
    ],
  });
  app.save(rateBuckets);
}, (app) => {
  const names = [
    "rate_buckets",
    "audit_events",
    "absence_justifications",
    "attendance",
    "qr_tokens",
    "sessions",
    "teacher_modules",
    "modules",
    "groups",
  ];
  for (const name of names) {
    try {
      const col = app.findCollectionByNameOrId(name);
      app.delete(col);
    } catch (_) {}
  }
});
