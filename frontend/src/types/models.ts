export type UserRole = "student" | "teacher" | "admin";

export interface GroupRecord {
  id: string;
  code: string;
  label: string;
  active: boolean;
}

export interface ModuleRecord {
  id: string;
  code: string;
  label: string;
  semester?: string;
  active: boolean;
}

export interface AuthUser {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  group: string;
  active: boolean;
  mustChangePassword: boolean;
}

export interface SessionRosterRow {
  studentId: string;
  name: string;
  email: string;
  attendance: {
    id: string;
    checkedAt: string;
    method: "qr" | "code" | "manual";
    status: "present" | "late";
    markedBy: string;
  } | null;
  justification: {
    id: string;
    reason: string;
    status: "pending" | "accepted" | "rejected";
    teacherComment: string;
    decidedAt: string;
    created: string;
  } | null;
}

export interface SessionAnomaly {
  type: string;
  clientIp: string;
  deltaSeconds: number;
  students: string[];
  message: string;
}

export interface SessionRosterResponse {
  session: {
    id: string;
    title: string;
    status: "planned" | "open" | "closed";
    startTime: string;
    endTime: string;
    graceMinutes: number;
    lateThresholdMinutes: number;
    isMakeup: boolean;
    parentSession: string;
    module: { id: string; code: string; label: string };
    group: { id: string; code: string; label: string };
  };
  counts: {
    totalStudents: number;
    presentCount: number;
    lateCount: number;
    checkedInCount: number;
    absentCount: number;
  };
  roster: SessionRosterRow[];
  anomalies: SessionAnomaly[];
}

export interface AiPrediction {
  studentId: string;
  studentName: string;
  riskScore: number;
  confidence: number;
  features: {
    recentAttendanceRate: number;
    consecutiveAbsences: number;
    timeSlot: number;
    recentLateRate: number;
    historySessionsCount: number;
  };
  explanation: string;
}

export interface AiRiskResponse {
  available: boolean;
  reason?: string;
  notice?: string;
  modelVersion?: string;
  architecture?: string;
  predictions: AiPrediction[];
}
