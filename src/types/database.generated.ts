export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.18"
  }
  public: {
    Tables: {
      academic_exceptions: {
        Row: {
          archived_at: string | null
          batch: string | null
          category: string
          course_id: string | null
          created_at: string
          ends_on: string
          id: string
          name: string
          owner_id: string
          semester_id: string
          starts_on: string
          teaching_suspended: boolean
          updated_at: string
          version: number
          weekdays: number[] | null
        }
        Insert: {
          archived_at?: string | null
          batch?: string | null
          category: string
          course_id?: string | null
          created_at?: string
          ends_on: string
          id?: string
          name: string
          owner_id?: string
          semester_id: string
          starts_on: string
          teaching_suspended: boolean
          updated_at?: string
          version?: number
          weekdays?: number[] | null
        }
        Update: {
          archived_at?: string | null
          batch?: string | null
          category?: string
          course_id?: string | null
          created_at?: string
          ends_on?: string
          id?: string
          name?: string
          owner_id?: string
          semester_id?: string
          starts_on?: string
          teaching_suspended?: boolean
          updated_at?: string
          version?: number
          weekdays?: number[] | null
        }
        Relationships: [
          {
            foreignKeyName: "academic_exceptions_owner_id_semester_id_course_id_fkey"
            columns: ["owner_id", "semester_id", "course_id"]
            isOneToOne: false
            referencedRelation: "courses"
            referencedColumns: ["owner_id", "semester_id", "id"]
          },
          {
            foreignKeyName: "academic_exceptions_owner_id_semester_id_fkey"
            columns: ["owner_id", "semester_id"]
            isOneToOne: false
            referencedRelation: "semesters"
            referencedColumns: ["owner_id", "id"]
          },
        ]
      }
      academic_revisions: {
        Row: {
          actor_id: string | null
          after_value: Json | null
          before_value: Json | null
          created_at: string
          entity_id: string
          entity_type: string
          id: number
          operation: string
          owner_id: string
        }
        Insert: {
          actor_id?: string | null
          after_value?: Json | null
          before_value?: Json | null
          created_at?: string
          entity_id: string
          entity_type: string
          id?: never
          operation: string
          owner_id: string
        }
        Update: {
          actor_id?: string | null
          after_value?: Json | null
          before_value?: Json | null
          created_at?: string
          entity_id?: string
          entity_type?: string
          id?: never
          operation?: string
          owner_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "academic_revisions_owner_id_fkey"
            columns: ["owner_id"]
            isOneToOne: false
            referencedRelation: "student_profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      assignments: {
        Row: {
          archived_at: string | null
          course_id: string
          created_at: string
          due_at: string | null
          due_override: boolean
          effort_minutes: number
          external_course: string | null
          external_due_at: string | null
          external_work: string | null
          id: string
          kind: string
          link: string | null
          owner_id: string
          priority: number
          reminder_minutes: number | null
          status: string
          submission_state: string | null
          title: string
          updated_at: string
        }
        Insert: {
          archived_at?: string | null
          course_id: string
          created_at?: string
          due_at?: string | null
          due_override?: boolean
          effort_minutes?: number
          external_course?: string | null
          external_due_at?: string | null
          external_work?: string | null
          id?: string
          kind?: string
          link?: string | null
          owner_id?: string
          priority?: number
          reminder_minutes?: number | null
          status?: string
          submission_state?: string | null
          title: string
          updated_at?: string
        }
        Update: {
          archived_at?: string | null
          course_id?: string
          created_at?: string
          due_at?: string | null
          due_override?: boolean
          effort_minutes?: number
          external_course?: string | null
          external_due_at?: string | null
          external_work?: string | null
          id?: string
          kind?: string
          link?: string | null
          owner_id?: string
          priority?: number
          reminder_minutes?: number | null
          status?: string
          submission_state?: string | null
          title?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "assignments_owner_id_course_id_fkey"
            columns: ["owner_id", "course_id"]
            isOneToOne: false
            referencedRelation: "courses"
            referencedColumns: ["owner_id", "id"]
          },
        ]
      }
      attendance_policies: {
        Row: {
          counting_unit: string
          course_id: string
          created_at: string
          effective_from: string
          excused_handling: string
          id: string
          owner_id: string
          retired_at: string | null
          revision: number
          rounding: string
          separate_attendance: boolean
          threshold_bps: number
          updated_at: string
        }
        Insert: {
          counting_unit: string
          course_id: string
          created_at?: string
          effective_from: string
          excused_handling: string
          id?: string
          owner_id?: string
          retired_at?: string | null
          revision: number
          rounding?: string
          separate_attendance?: boolean
          threshold_bps: number
          updated_at?: string
        }
        Update: {
          counting_unit?: string
          course_id?: string
          created_at?: string
          effective_from?: string
          excused_handling?: string
          id?: string
          owner_id?: string
          retired_at?: string | null
          revision?: number
          rounding?: string
          separate_attendance?: boolean
          threshold_bps?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "attendance_policies_owner_id_course_id_fkey"
            columns: ["owner_id", "course_id"]
            isOneToOne: false
            referencedRelation: "courses"
            referencedColumns: ["owner_id", "id"]
          },
        ]
      }
      attendance_records: {
        Row: {
          correction_reason: string
          created_at: string
          id: string
          lecture_id: string
          lecture_status: string
          owner_id: string
          status: string
          updated_at: string
          version: number
        }
        Insert: {
          correction_reason: string
          created_at?: string
          id?: string
          lecture_id: string
          lecture_status?: string
          owner_id?: string
          status: string
          updated_at?: string
          version?: number
        }
        Update: {
          correction_reason?: string
          created_at?: string
          id?: string
          lecture_id?: string
          lecture_status?: string
          owner_id?: string
          status?: string
          updated_at?: string
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "attendance_records_owner_id_lecture_id_lecture_status_fkey"
            columns: ["owner_id", "lecture_id", "lecture_status"]
            isOneToOne: false
            referencedRelation: "lecture_occurrences"
            referencedColumns: ["owner_id", "id", "status"]
          },
        ]
      }
      courses: {
        Row: {
          archived_at: string | null
          code: string
          created_at: string
          credits: number | null
          delivery_type: string
          id: string
          instructor: string | null
          name: string
          owner_id: string
          semester_id: string
          separate_attendance: boolean
          threshold_bps: number
          updated_at: string
        }
        Insert: {
          archived_at?: string | null
          code: string
          created_at?: string
          credits?: number | null
          delivery_type?: string
          id?: string
          instructor?: string | null
          name: string
          owner_id?: string
          semester_id: string
          separate_attendance?: boolean
          threshold_bps?: number
          updated_at?: string
        }
        Update: {
          archived_at?: string | null
          code?: string
          created_at?: string
          credits?: number | null
          delivery_type?: string
          id?: string
          instructor?: string | null
          name?: string
          owner_id?: string
          semester_id?: string
          separate_attendance?: boolean
          threshold_bps?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "courses_owner_id_semester_id_fkey"
            columns: ["owner_id", "semester_id"]
            isOneToOne: false
            referencedRelation: "semesters"
            referencedColumns: ["owner_id", "id"]
          },
        ]
      }
      lecture_occurrences: {
        Row: {
          academic_date: string
          attendance_category: string | null
          batch: string | null
          correction_reason: string
          course_id: string
          created_at: string
          ends_at: string
          id: string
          lecture_type: string | null
          owner_id: string
          periods: number | null
          policy_id: string | null
          replacement_id: string | null
          room: string | null
          schedule_suppressed: boolean
          starts_at: string
          status: string
          teacher: string | null
          timetable_rule_id: string | null
          timezone: string
          updated_at: string
          version: number
        }
        Insert: {
          academic_date: string
          attendance_category?: string | null
          batch?: string | null
          correction_reason?: string
          course_id: string
          created_at?: string
          ends_at: string
          id?: string
          lecture_type?: string | null
          owner_id?: string
          periods?: number | null
          policy_id?: string | null
          replacement_id?: string | null
          room?: string | null
          schedule_suppressed?: boolean
          starts_at: string
          status?: string
          teacher?: string | null
          timetable_rule_id?: string | null
          timezone: string
          updated_at?: string
          version?: number
        }
        Update: {
          academic_date?: string
          attendance_category?: string | null
          batch?: string | null
          correction_reason?: string
          course_id?: string
          created_at?: string
          ends_at?: string
          id?: string
          lecture_type?: string | null
          owner_id?: string
          periods?: number | null
          policy_id?: string | null
          replacement_id?: string | null
          room?: string | null
          schedule_suppressed?: boolean
          starts_at?: string
          status?: string
          teacher?: string | null
          timetable_rule_id?: string | null
          timezone?: string
          updated_at?: string
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "lecture_occurrences_owner_id_course_id_fkey"
            columns: ["owner_id", "course_id"]
            isOneToOne: false
            referencedRelation: "courses"
            referencedColumns: ["owner_id", "id"]
          },
          {
            foreignKeyName: "lecture_occurrences_owner_id_course_id_replacement_id_fkey"
            columns: ["owner_id", "course_id", "replacement_id"]
            isOneToOne: false
            referencedRelation: "lecture_occurrences"
            referencedColumns: ["owner_id", "course_id", "id"]
          },
          {
            foreignKeyName: "lecture_occurrences_owner_id_course_id_timetable_rule_id_fkey"
            columns: ["owner_id", "course_id", "timetable_rule_id"]
            isOneToOne: false
            referencedRelation: "timetable_rules"
            referencedColumns: ["owner_id", "course_id", "id"]
          },
          {
            foreignKeyName: "lecture_policy_fk"
            columns: ["owner_id", "course_id", "policy_id"]
            isOneToOne: false
            referencedRelation: "attendance_policies"
            referencedColumns: ["owner_id", "course_id", "id"]
          },
        ]
      }
      onboarding_drafts: {
        Row: {
          base_semester_updated_at: string | null
          completed_at: string | null
          created_at: string
          id: string
          owner_id: string
          payload: Json
          semester_id: string | null
          status: string
          step: number
          updated_at: string
          version: number
        }
        Insert: {
          base_semester_updated_at?: string | null
          completed_at?: string | null
          created_at?: string
          id?: string
          owner_id?: string
          payload?: Json
          semester_id?: string | null
          status?: string
          step?: number
          updated_at?: string
          version?: number
        }
        Update: {
          base_semester_updated_at?: string | null
          completed_at?: string | null
          created_at?: string
          id?: string
          owner_id?: string
          payload?: Json
          semester_id?: string | null
          status?: string
          step?: number
          updated_at?: string
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "onboarding_drafts_owner_id_fkey"
            columns: ["owner_id"]
            isOneToOne: false
            referencedRelation: "student_profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "onboarding_drafts_owner_id_semester_id_fkey"
            columns: ["owner_id", "semester_id"]
            isOneToOne: false
            referencedRelation: "semesters"
            referencedColumns: ["owner_id", "id"]
          },
        ]
      }
      opening_attendance_balances: {
        Row: {
          attended: number
          category: string
          conducted: number
          correction_reason: string
          course_id: string
          created_at: string
          cutoff_on: string
          excused: number
          id: string
          owner_id: string
          policy_id: string
          source: string | null
          updated_at: string
          version: number
        }
        Insert: {
          attended: number
          category: string
          conducted: number
          correction_reason: string
          course_id: string
          created_at?: string
          cutoff_on: string
          excused?: number
          id?: string
          owner_id?: string
          policy_id: string
          source?: string | null
          updated_at?: string
          version?: number
        }
        Update: {
          attended?: number
          category?: string
          conducted?: number
          correction_reason?: string
          course_id?: string
          created_at?: string
          cutoff_on?: string
          excused?: number
          id?: string
          owner_id?: string
          policy_id?: string
          source?: string | null
          updated_at?: string
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "opening_attendance_balances_owner_id_course_id_fkey"
            columns: ["owner_id", "course_id"]
            isOneToOne: false
            referencedRelation: "courses"
            referencedColumns: ["owner_id", "id"]
          },
          {
            foreignKeyName: "opening_attendance_balances_owner_id_course_id_policy_id_fkey"
            columns: ["owner_id", "course_id", "policy_id"]
            isOneToOne: false
            referencedRelation: "attendance_policies"
            referencedColumns: ["owner_id", "course_id", "id"]
          },
        ]
      }
      semesters: {
        Row: {
          academic_year: string | null
          archived_at: string | null
          branch: string | null
          created_at: string
          ends_on: string
          id: string
          institution: string | null
          lab_batch: string | null
          name: string
          onboarding_completed_at: string | null
          owner_id: string
          program: string | null
          section: string | null
          starts_on: string
          student_identifier: string | null
          timezone: string | null
          updated_at: string
          working_weekdays: number[] | null
        }
        Insert: {
          academic_year?: string | null
          archived_at?: string | null
          branch?: string | null
          created_at?: string
          ends_on: string
          id?: string
          institution?: string | null
          lab_batch?: string | null
          name: string
          onboarding_completed_at?: string | null
          owner_id?: string
          program?: string | null
          section?: string | null
          starts_on: string
          student_identifier?: string | null
          timezone?: string | null
          updated_at?: string
          working_weekdays?: number[] | null
        }
        Update: {
          academic_year?: string | null
          archived_at?: string | null
          branch?: string | null
          created_at?: string
          ends_on?: string
          id?: string
          institution?: string | null
          lab_batch?: string | null
          name?: string
          onboarding_completed_at?: string | null
          owner_id?: string
          program?: string | null
          section?: string | null
          starts_on?: string
          student_identifier?: string | null
          timezone?: string | null
          updated_at?: string
          working_weekdays?: number[] | null
        }
        Relationships: [
          {
            foreignKeyName: "semesters_owner_id_fkey"
            columns: ["owner_id"]
            isOneToOne: false
            referencedRelation: "student_profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      student_profiles: {
        Row: {
          academic_year: string | null
          active_semester_id: string | null
          attendance_target_bps: number
          college: string | null
          course_branch: string | null
          created_at: string
          display_name: string
          enrollment_number: string | null
          id: string
          reminders_enabled: boolean
          timezone: string
          university: string | null
          updated_at: string
          username: string | null
        }
        Insert: {
          academic_year?: string | null
          active_semester_id?: string | null
          attendance_target_bps?: number
          college?: string | null
          course_branch?: string | null
          created_at?: string
          display_name?: string
          enrollment_number?: string | null
          id: string
          reminders_enabled?: boolean
          timezone?: string
          university?: string | null
          updated_at?: string
          username?: string | null
        }
        Update: {
          academic_year?: string | null
          active_semester_id?: string | null
          attendance_target_bps?: number
          college?: string | null
          course_branch?: string | null
          created_at?: string
          display_name?: string
          enrollment_number?: string | null
          id?: string
          reminders_enabled?: boolean
          timezone?: string
          university?: string | null
          updated_at?: string
          username?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "own_active_semester"
            columns: ["id", "active_semester_id"]
            isOneToOne: false
            referencedRelation: "semesters"
            referencedColumns: ["owner_id", "id"]
          },
        ]
      }
      timetable_rules: {
        Row: {
          batch: string | null
          cadence: number
          course_id: string
          created_at: string
          id: string
          lecture_type: string | null
          local_end: string
          local_start: string
          owner_id: string
          periods: number
          retired_at: string | null
          room: string | null
          series_id: string | null
          superseded_on: string | null
          teacher: string | null
          timezone: string
          updated_at: string
          valid_from: string
          valid_until: string
          weekday: number
        }
        Insert: {
          batch?: string | null
          cadence?: number
          course_id: string
          created_at?: string
          id?: string
          lecture_type?: string | null
          local_end: string
          local_start: string
          owner_id?: string
          periods?: number
          retired_at?: string | null
          room?: string | null
          series_id?: string | null
          superseded_on?: string | null
          teacher?: string | null
          timezone: string
          updated_at?: string
          valid_from: string
          valid_until: string
          weekday: number
        }
        Update: {
          batch?: string | null
          cadence?: number
          course_id?: string
          created_at?: string
          id?: string
          lecture_type?: string | null
          local_end?: string
          local_start?: string
          owner_id?: string
          periods?: number
          retired_at?: string | null
          room?: string | null
          series_id?: string | null
          superseded_on?: string | null
          teacher?: string | null
          timezone?: string
          updated_at?: string
          valid_from?: string
          valid_until?: string
          weekday?: number
        }
        Relationships: [
          {
            foreignKeyName: "timetable_rules_owner_id_course_id_fkey"
            columns: ["owner_id", "course_id"]
            isOneToOne: false
            referencedRelation: "courses"
            referencedColumns: ["owner_id", "id"]
          },
        ]
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      academic_schedule_write: {
        Args: { body: Json; request_key: string }
        Returns: Json
      }
      account_attempt: {
        Args: { kind: string; subject: string; succeeded?: boolean }
        Returns: boolean
      }
      account_email_taken: { Args: { address: string }; Returns: boolean }
      account_export: { Args: never; Returns: Json }
      account_rate: { Args: { bucket: string }; Returns: boolean }
      account_reset: { Args: { confirmation: string }; Returns: Json }
      account_session_live: { Args: never; Returns: boolean }
      account_sign_in_email: { Args: { name: string }; Returns: string }
      account_workspace_counts: { Args: never; Returns: Json }
      account_write: {
        Args: { body: Json; operation: string; request_key: string }
        Returns: Json
      }
      block_b_allow_upload: { Args: never; Returns: boolean }
      block_b_answer: {
        Args: {
          answer_text: string
          references_used: Json
          student: string
          turn: string
        }
        Returns: boolean
      }
      block_b_ask: {
        Args: {
          course: string
          grounded: boolean
          image: string
          mode: string
          question: string
          request_key: string
        }
        Returns: Json
      }
      block_b_baseline_export: { Args: never; Returns: Json }
      block_b_claim: { Args: never; Returns: Json }
      block_b_classroom_connect: {
        Args: { encrypted: string; google_id: string; student: string }
        Returns: string
      }
      block_b_classroom_credential: {
        Args: { student: string }
        Returns: string
      }
      block_b_classroom_manage: {
        Args: {
          action: string
          external_course_id: string
          local_course: string
        }
        Returns: boolean
      }
      block_b_classroom_payload: {
        Args: { job_id: string; token: string }
        Returns: Json
      }
      block_b_classroom_rotate: {
        Args: {
          credential: string
          generation: string
          job_id: string
          token: string
        }
        Returns: boolean
      }
      block_b_classroom_view: { Args: never; Returns: Json }
      block_b_document_action: {
        Args: { action: string; document: string; request_key: string }
        Returns: boolean
      }
      block_b_finish_document: {
        Args: {
          code: string
          job_id: string
          result: Json
          retry_seconds: number
          token: string
        }
        Returns: boolean
      }
      block_b_finish_integration: {
        Args: {
          code: string
          job_id: string
          result: Json
          retry_seconds: number
          token: string
        }
        Returns: boolean
      }
      block_b_inbox_manage: { Args: { input: Json }; Returns: boolean }
      block_b_inbox_view: { Args: never; Returns: Json }
      block_b_mutate: {
        Args: { input: Json; request_key: string }
        Returns: Json
      }
      block_b_oauth: {
        Args: { digest_value: string; verifier_value?: string }
        Returns: string
      }
      block_b_original: { Args: { document: string }; Returns: Json }
      block_b_prune: { Args: never; Returns: undefined }
      block_b_push_payload: {
        Args: { job_id: string; token: string }
        Returns: Json
      }
      block_b_study_export: { Args: never; Returns: Json }
      block_b_tick: { Args: { schedule_push: boolean }; Returns: undefined }
      block_b_upload: { Args: { input: Json; student: string }; Returns: Json }
      block_b_workspace: {
        Args: { selected_course?: string; semester: string; view_name: string }
        Returns: Json
      }
      onboarding_context: { Args: { semester: string }; Returns: Json }
      onboarding_finish: {
        Args: { body: Json; request_key: string }
        Returns: Json
      }
      onboarding_save: {
        Args: { body: Json; request_key: string }
        Returns: Json
      }
    }
    Enums: {
      [_ in never]: never
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {},
  },
} as const
