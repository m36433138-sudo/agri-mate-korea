type MachineRef = {
  id: string;
  model_name: string;
  serial_number: string;
  customer_id: string | null;
  customers: { name: string } | null;
};

export type ErrorCodeLogRow = {
  id: string;
  /** 수리 이력에서 가져온 기록이면 수리, 바로 적은 기록이면 없음 */
  repair_id: string | null;
  machine_id?: string | null;
  model_name?: string | null;
  occurred_on?: string | null;
  technician?: string | null;
  cause?: string | null;
  parts_used?: string | null;
  error_code: string;
  symptom: string | null;
  action_taken: string | null;
  is_resolved: boolean;
  resolved_at: string | null;
  notes: string | null;
  created_at: string;
  photo_paths: string[];
  repairs: {
    id: string;
    repair_date: string;
    technician: string | null;
    repair_content: string | null;
    machines: MachineRef | null;
  } | null;
  /** 바로 적은 기록의 기계 */
  machine?: MachineRef | null;
};
