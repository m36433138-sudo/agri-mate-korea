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
    PostgrestVersion: "14.4"
  }
  public: {
    Tables: {
      accounting_account_map: {
        Row: {
          code: string
          id: string
          key: string
          name: string
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          code: string
          id?: string
          key: string
          name: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          code?: string
          id?: string
          key?: string
          name?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: []
      }
      accounting_close_log: {
        Row: {
          action: string
          actor: string | null
          actor_name: string | null
          created_at: string
          id: string
          note: string | null
          through_after: string | null
          through_before: string | null
          totals: Json | null
        }
        ComputedFields: never
        Insert: {
          action: string
          actor?: string | null
          actor_name?: string | null
          created_at?: string
          id?: string
          note?: string | null
          through_after?: string | null
          through_before?: string | null
          totals?: Json | null
        }
        Update: {
          action?: string
          actor?: string | null
          actor_name?: string | null
          created_at?: string
          id?: string
          note?: string | null
          through_after?: string | null
          through_before?: string | null
          totals?: Json | null
        }
        Relationships: []
      }
      ai_chats: {
        Row: {
          created_at: string
          id: string
          last_at: string
          title: string
          user_id: string
          user_name: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          last_at?: string
          title: string
          user_id: string
          user_name?: string | null
        }
        Update: {
          created_at?: string
          id?: string
          last_at?: string
          title?: string
          user_id?: string
          user_name?: string | null
        }
        Relationships: []
      }
      ai_messages: {
        Row: {
          chat_id: string
          content: string
          created_at: string
          finished_at: string | null
          helpful: boolean | null
          id: string
          meta: NonNullable<Json>
          replaced: boolean
          role: string
          seq: number
          status: string
        }
        ComputedFields: never
        Insert: {
          chat_id: string
          content?: string
          created_at?: string
          finished_at?: string | null
          helpful?: boolean | null
          id?: string
          meta?: NonNullable<Json>
          replaced?: boolean
          role: string
          seq?: never
          status?: string
        }
        Update: {
          chat_id?: string
          content?: string
          created_at?: string
          finished_at?: string | null
          helpful?: boolean | null
          id?: string
          meta?: NonNullable<Json>
          replaced?: boolean
          role?: string
          seq?: never
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "ai_messages_chat_id_fkey"
            columns: ["chat_id"]
            isOneToOne: false
            referencedRelation: "ai_chats"
            referencedColumns: ["id"]
          },
        ]
      }
      ai_settings: {
        Row: {
          daily_budget_krw: number
          enabled: boolean
          feature_daily: NonNullable<Json>
          id: boolean
          per_user_daily: number
          updated_at: string
          updated_by: string | null
          usd_krw: number
        }
        ComputedFields: never
        Insert: {
          daily_budget_krw?: number
          enabled?: boolean
          feature_daily?: NonNullable<Json>
          id?: boolean
          per_user_daily?: number
          updated_at?: string
          updated_by?: string | null
          usd_krw?: number
        }
        Update: {
          daily_budget_krw?: number
          enabled?: boolean
          feature_daily?: NonNullable<Json>
          id?: boolean
          per_user_daily?: number
          updated_at?: string
          updated_by?: string | null
          usd_krw?: number
        }
        Relationships: []
      }
      ai_usage: {
        Row: {
          cache_read_tokens: number
          cache_write_tokens: number
          cost_usd: number
          created_at: string
          day: string
          error: string | null
          feature: string
          finished_at: string | null
          id: string
          input_tokens: number
          model: string | null
          output_tokens: number
          status: string
          user_id: string | null
          user_name: string | null
        }
        ComputedFields: never
        Insert: {
          cache_read_tokens?: number
          cache_write_tokens?: number
          cost_usd?: number
          created_at?: string
          day?: string
          error?: string | null
          feature: string
          finished_at?: string | null
          id?: string
          input_tokens?: number
          model?: string | null
          output_tokens?: number
          status?: string
          user_id?: string | null
          user_name?: string | null
        }
        Update: {
          cache_read_tokens?: number
          cache_write_tokens?: number
          cost_usd?: number
          created_at?: string
          day?: string
          error?: string | null
          feature?: string
          finished_at?: string | null
          id?: string
          input_tokens?: number
          model?: string | null
          output_tokens?: number
          status?: string
          user_id?: string | null
          user_name?: string | null
        }
        Relationships: []
      }
      app_updates: {
        Row: {
          area: string | null
          body: string | null
          created_at: string
          created_by: string | null
          id: string
          kind: string
          published_on: string
          title: string
        }
        ComputedFields: never
        Insert: {
          area?: string | null
          body?: string | null
          created_at?: string
          created_by?: string | null
          id?: string
          kind: string
          published_on?: string
          title: string
        }
        Update: {
          area?: string | null
          body?: string | null
          created_at?: string
          created_by?: string | null
          id?: string
          kind?: string
          published_on?: string
          title?: string
        }
        Relationships: []
      }
      assets_equipment: {
        Row: {
          category: string
          created_at: string
          id: string
          name: string
          notes: string | null
          purchase_date: string | null
          purchase_price: number | null
          serial_number: string | null
          status: string
          vendor: string | null
        }
        ComputedFields: never
        Insert: {
          category?: string
          created_at?: string
          id?: string
          name: string
          notes?: string | null
          purchase_date?: string | null
          purchase_price?: number | null
          serial_number?: string | null
          status?: string
          vendor?: string | null
        }
        Update: {
          category?: string
          created_at?: string
          id?: string
          name?: string
          notes?: string | null
          purchase_date?: string | null
          purchase_price?: number | null
          serial_number?: string | null
          status?: string
          vendor?: string | null
        }
        Relationships: []
      }
      assets_properties: {
        Row: {
          address: string | null
          area: number | null
          area_unit: string
          created_at: string
          id: string
          latitude: number | null
          longitude: number | null
          name: string
          notes: string | null
          property_type: string
          purchase_date: string | null
          purchase_price: number | null
        }
        ComputedFields: never
        Insert: {
          address?: string | null
          area?: number | null
          area_unit?: string
          created_at?: string
          id?: string
          latitude?: number | null
          longitude?: number | null
          name: string
          notes?: string | null
          property_type?: string
          purchase_date?: string | null
          purchase_price?: number | null
        }
        Update: {
          address?: string | null
          area?: number | null
          area_unit?: string
          created_at?: string
          id?: string
          latitude?: number | null
          longitude?: number | null
          name?: string
          notes?: string | null
          property_type?: string
          purchase_date?: string | null
          purchase_price?: number | null
        }
        Relationships: []
      }
      assets_vehicle_maintenance: {
        Row: {
          cost: number | null
          created_at: string
          date: string
          id: string
          maintenance_type: string
          mileage: number | null
          next_inspection_due: string | null
          notes: string | null
          prev_inspection_due: string | null
          vehicle_id: string
        }
        ComputedFields: never
        Insert: {
          cost?: number | null
          created_at?: string
          date: string
          id?: string
          maintenance_type: string
          mileage?: number | null
          next_inspection_due?: string | null
          notes?: string | null
          prev_inspection_due?: string | null
          vehicle_id: string
        }
        Update: {
          cost?: number | null
          created_at?: string
          date?: string
          id?: string
          maintenance_type?: string
          mileage?: number | null
          next_inspection_due?: string | null
          notes?: string | null
          prev_inspection_due?: string | null
          vehicle_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "assets_vehicle_maintenance_vehicle_id_fkey"
            columns: ["vehicle_id"]
            isOneToOne: false
            referencedRelation: "assets_vehicles"
            referencedColumns: ["id"]
          },
        ]
      }
      assets_vehicles: {
        Row: {
          created_at: string
          current_mileage: number | null
          id: string
          inspection_cycle_months: number | null
          inspection_due: string | null
          inspection_notify: string | null
          name: string
          notes: string | null
          plate_number: string | null
          purchase_date: string | null
          purchase_price: number | null
          status: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          current_mileage?: number | null
          id?: string
          inspection_cycle_months?: number | null
          inspection_due?: string | null
          inspection_notify?: string | null
          name: string
          notes?: string | null
          plate_number?: string | null
          purchase_date?: string | null
          purchase_price?: number | null
          status?: string
        }
        Update: {
          created_at?: string
          current_mileage?: number | null
          id?: string
          inspection_cycle_months?: number | null
          inspection_due?: string | null
          inspection_notify?: string | null
          name?: string
          notes?: string | null
          plate_number?: string | null
          purchase_date?: string | null
          purchase_price?: number | null
          status?: string
        }
        Relationships: []
      }
      attachment_brands: {
        Row: {
          created_at: string
          id: string
          is_active: boolean
          name: string
          sort_order: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          is_active?: boolean
          name: string
          sort_order?: number
          updated_at?: string
        }
        Update: {
          created_at?: string
          id?: string
          is_active?: boolean
          name?: string
          sort_order?: number
          updated_at?: string
        }
        Relationships: []
      }
      attachment_catalog: {
        Row: {
          brand: string
          category: string | null
          created_at: string
          id: string
          is_active: boolean
          model: string | null
          name: string
          notes: string | null
          rotary_blade_options: string[]
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          brand: string
          category?: string | null
          created_at?: string
          id?: string
          is_active?: boolean
          model?: string | null
          name: string
          notes?: string | null
          rotary_blade_options?: string[]
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          brand?: string
          category?: string | null
          created_at?: string
          id?: string
          is_active?: boolean
          model?: string | null
          name?: string
          notes?: string | null
          rotary_blade_options?: string[]
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: []
      }
      attendance_breaks: {
        Row: {
          created_at: string
          date: string
          employee_id: string
          ended_at: string | null
          id: string
          reason: string | null
          started_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          date: string
          employee_id: string
          ended_at?: string | null
          id?: string
          reason?: string | null
          started_at?: string
        }
        Update: {
          created_at?: string
          date?: string
          employee_id?: string
          ended_at?: string | null
          id?: string
          reason?: string | null
          started_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "attendance_breaks_employee_id_fkey"
            columns: ["employee_id"]
            isOneToOne: false
            referencedRelation: "employees"
            referencedColumns: ["id"]
          },
        ]
      }
      attendance_records: {
        Row: {
          afternoon_ot_minutes: number
          break_minutes: number
          clock_in: string | null
          clock_out: string | null
          created_at: string
          date: string
          employee_id: string
          id: string
          is_holiday: boolean
          is_modified: boolean
          is_settled: boolean
          latitude_in: number | null
          latitude_out: number | null
          longitude_in: number | null
          longitude_out: number | null
          modification_reason: string | null
          morning_ot_minutes: number
          overtime_minutes: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          afternoon_ot_minutes?: number
          break_minutes?: number
          clock_in?: string | null
          clock_out?: string | null
          created_at?: string
          date: string
          employee_id: string
          id?: string
          is_holiday?: boolean
          is_modified?: boolean
          is_settled?: boolean
          latitude_in?: number | null
          latitude_out?: number | null
          longitude_in?: number | null
          longitude_out?: number | null
          modification_reason?: string | null
          morning_ot_minutes?: number
          overtime_minutes?: number
          updated_at?: string
        }
        Update: {
          afternoon_ot_minutes?: number
          break_minutes?: number
          clock_in?: string | null
          clock_out?: string | null
          created_at?: string
          date?: string
          employee_id?: string
          id?: string
          is_holiday?: boolean
          is_modified?: boolean
          is_settled?: boolean
          latitude_in?: number | null
          latitude_out?: number | null
          longitude_in?: number | null
          longitude_out?: number | null
          modification_reason?: string | null
          morning_ot_minutes?: number
          overtime_minutes?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "attendance_records_employee_id_fkey"
            columns: ["employee_id"]
            isOneToOne: false
            referencedRelation: "employees"
            referencedColumns: ["id"]
          },
        ]
      }
      audit_log: {
        Row: {
          action: string
          at: string
          changed: Json | null
          id: number
          row_id: string | null
          table_name: string
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          action: string
          at?: string
          changed?: Json | null
          id?: number
          row_id?: string | null
          table_name: string
          user_id?: string | null
        }
        Update: {
          action?: string
          at?: string
          changed?: Json | null
          id?: number
          row_id?: string | null
          table_name?: string
          user_id?: string | null
        }
        Relationships: []
      }
      bank_accounts: {
        Row: {
          account_number_hash: string
          account_number_masked: string
          bank_code: string
          bank_name: string
          branch: string | null
          company_id: string
          created_at: string
          created_by: string | null
          id: string
          is_active: boolean
          last_bank_at: string | null
          last_bank_balance: number | null
          last_synced_at: string | null
          nickname: string
          opening_balance: number
          opening_date: string
          sort_order: number
          sync_provider: string
          sync_status: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          account_number_hash: string
          account_number_masked: string
          bank_code?: string
          bank_name?: string
          branch?: string | null
          company_id: string
          created_at?: string
          created_by?: string | null
          id?: string
          is_active?: boolean
          last_bank_at?: string | null
          last_bank_balance?: number | null
          last_synced_at?: string | null
          nickname: string
          opening_balance?: number
          opening_date: string
          sort_order?: number
          sync_provider?: string
          sync_status?: string
          updated_at?: string
        }
        Update: {
          account_number_hash?: string
          account_number_masked?: string
          bank_code?: string
          bank_name?: string
          branch?: string | null
          company_id?: string
          created_at?: string
          created_by?: string | null
          id?: string
          is_active?: boolean
          last_bank_at?: string | null
          last_bank_balance?: number | null
          last_synced_at?: string | null
          nickname?: string
          opening_balance?: number
          opening_date?: string
          sort_order?: number
          sync_provider?: string
          sync_status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "bank_accounts_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
        ]
      }
      bank_category_rules: {
        Row: {
          category: string
          created_at: string
          created_by: string | null
          id: string
          keyword: string
        }
        ComputedFields: never
        Insert: {
          category: string
          created_at?: string
          created_by?: string | null
          id?: string
          keyword: string
        }
        Update: {
          category?: string
          created_at?: string
          created_by?: string | null
          id?: string
          keyword?: string
        }
        Relationships: []
      }
      bank_deposits: {
        Row: {
          allocations: NonNullable<Json>
          amount: number
          balance: number | null
          bank: string
          bank_account_id: string | null
          bank_transaction_id: string | null
          created_at: string
          customer_id: string | null
          decided_at: string | null
          decided_by: string | null
          dedupe_key: string
          deposited_at: string
          depositor_name: string | null
          id: string
          note: string | null
          others: NonNullable<Json>
          raw_text: string
          source: string
          status: string
          unallocated_amount: number
        }
        ComputedFields: never
        Insert: {
          allocations?: NonNullable<Json>
          amount: number
          balance?: number | null
          bank?: string
          bank_account_id?: string | null
          bank_transaction_id?: string | null
          created_at?: string
          customer_id?: string | null
          decided_at?: string | null
          decided_by?: string | null
          dedupe_key: string
          deposited_at: string
          depositor_name?: string | null
          id?: string
          note?: string | null
          others?: NonNullable<Json>
          raw_text: string
          source?: string
          status?: string
          unallocated_amount?: number
        }
        Update: {
          allocations?: NonNullable<Json>
          amount?: number
          balance?: number | null
          bank?: string
          bank_account_id?: string | null
          bank_transaction_id?: string | null
          created_at?: string
          customer_id?: string | null
          decided_at?: string | null
          decided_by?: string | null
          dedupe_key?: string
          deposited_at?: string
          depositor_name?: string | null
          id?: string
          note?: string | null
          others?: NonNullable<Json>
          raw_text?: string
          source?: string
          status?: string
          unallocated_amount?: number
        }
        Relationships: [
          {
            foreignKeyName: "bank_deposits_bank_account_id_fkey"
            columns: ["bank_account_id"]
            isOneToOne: false
            referencedRelation: "bank_accounts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bank_deposits_bank_transaction_id_fkey"
            columns: ["bank_transaction_id"]
            isOneToOne: false
            referencedRelation: "bank_transactions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bank_deposits_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
        ]
      }
      bank_excluded_accounts: {
        Row: {
          account_number_masked: string
          created_at: string
          created_by: string | null
          created_by_name: string | null
          id: string
        }
        ComputedFields: never
        Insert: {
          account_number_masked: string
          created_at?: string
          created_by?: string | null
          created_by_name?: string | null
          id?: string
        }
        Update: {
          account_number_masked?: string
          created_at?: string
          created_by?: string | null
          created_by_name?: string | null
          id?: string
        }
        Relationships: []
      }
      bank_party_habits: {
        Row: {
          branch: string | null
          direction: string
          hits: number
          id: string
          kind: string
          label: string
          last_used_at: string
          name_norm: string
          ref_id: string | null
        }
        ComputedFields: never
        Insert: {
          branch?: string | null
          direction: string
          hits?: number
          id?: string
          kind: string
          label?: string
          last_used_at?: string
          name_norm: string
          ref_id?: string | null
        }
        Update: {
          branch?: string | null
          direction?: string
          hits?: number
          id?: string
          kind?: string
          label?: string
          last_used_at?: string
          name_norm?: string
          ref_id?: string | null
        }
        Relationships: []
      }
      bank_sync_runs: {
        Row: {
          ambiguous: number
          bank_account_id: string
          before_opening: number
          book_balance: number | null
          created_at: string
          created_by: string | null
          created_by_name: string | null
          duplicate: number
          file_balance: number | null
          file_name: string | null
          from_date: string | null
          id: string
          inserted: number
          merged: number
          pre_switch: number
          source: string
          to_date: string | null
          total: number
        }
        ComputedFields: never
        Insert: {
          ambiguous?: number
          bank_account_id: string
          before_opening?: number
          book_balance?: number | null
          created_at?: string
          created_by?: string | null
          created_by_name?: string | null
          duplicate?: number
          file_balance?: number | null
          file_name?: string | null
          from_date?: string | null
          id?: string
          inserted?: number
          merged?: number
          pre_switch?: number
          source: string
          to_date?: string | null
          total?: number
        }
        Update: {
          ambiguous?: number
          bank_account_id?: string
          before_opening?: number
          book_balance?: number | null
          created_at?: string
          created_by?: string | null
          created_by_name?: string | null
          duplicate?: number
          file_balance?: number | null
          file_name?: string | null
          from_date?: string | null
          id?: string
          inserted?: number
          merged?: number
          pre_switch?: number
          source?: string
          to_date?: string | null
          total?: number
        }
        Relationships: [
          {
            foreignKeyName: "bank_sync_runs_bank_account_id_fkey"
            columns: ["bank_account_id"]
            isOneToOne: false
            referencedRelation: "bank_accounts"
            referencedColumns: ["id"]
          },
        ]
      }
      bank_target_sources: {
        Row: {
          active: boolean
          key: string
          label: string
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          key: string
          label: string
        }
        Update: {
          active?: boolean
          key?: string
          label?: string
        }
        Relationships: []
      }
      bank_transactions: {
        Row: {
          amount: number
          balance_after: number | null
          bank_account_id: string
          card_id: string | null
          counterparty: string | null
          created_at: string
          cross_company: boolean
          decided_at: string | null
          decided_by: string | null
          decided_by_name: string | null
          description: string | null
          direction: string
          external_tx_id: string | null
          habit_id: string | null
          id: string
          inter_company: boolean
          line_no: number | null
          match_kinds: string[]
          match_status: string
          match_type: string | null
          memo: string | null
          note: string | null
          occurred_at: string
          pair_tx_id: string | null
          raw_text: string | null
          source: string
          sync_run_id: string | null
          time_known: boolean
          to_account_id: string | null
          tx_date: string
          tx_fingerprint: string
        }
        ComputedFields: never
        Insert: {
          amount: number
          balance_after?: number | null
          bank_account_id: string
          card_id?: string | null
          counterparty?: string | null
          created_at?: string
          cross_company?: boolean
          decided_at?: string | null
          decided_by?: string | null
          decided_by_name?: string | null
          description?: string | null
          direction: string
          external_tx_id?: string | null
          habit_id?: string | null
          id?: string
          inter_company?: boolean
          line_no?: number | null
          match_kinds?: string[]
          match_status?: string
          match_type?: string | null
          memo?: string | null
          note?: string | null
          occurred_at: string
          pair_tx_id?: string | null
          raw_text?: string | null
          source: string
          sync_run_id?: string | null
          time_known?: boolean
          to_account_id?: string | null
          tx_date: string
          tx_fingerprint: string
        }
        Update: {
          amount?: number
          balance_after?: number | null
          bank_account_id?: string
          card_id?: string | null
          counterparty?: string | null
          created_at?: string
          cross_company?: boolean
          decided_at?: string | null
          decided_by?: string | null
          decided_by_name?: string | null
          description?: string | null
          direction?: string
          external_tx_id?: string | null
          habit_id?: string | null
          id?: string
          inter_company?: boolean
          line_no?: number | null
          match_kinds?: string[]
          match_status?: string
          match_type?: string | null
          memo?: string | null
          note?: string | null
          occurred_at?: string
          pair_tx_id?: string | null
          raw_text?: string | null
          source?: string
          sync_run_id?: string | null
          time_known?: boolean
          to_account_id?: string | null
          tx_date?: string
          tx_fingerprint?: string
        }
        Relationships: [
          {
            foreignKeyName: "bank_transactions_bank_account_id_fkey"
            columns: ["bank_account_id"]
            isOneToOne: false
            referencedRelation: "bank_accounts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bank_transactions_card_id_fkey"
            columns: ["card_id"]
            isOneToOne: false
            referencedRelation: "company_cards"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bank_transactions_pair_tx_id_fkey"
            columns: ["pair_tx_id"]
            isOneToOne: false
            referencedRelation: "bank_transactions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bank_transactions_sync_run_id_fkey"
            columns: ["sync_run_id"]
            isOneToOne: false
            referencedRelation: "bank_sync_runs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bank_transactions_to_account_id_fkey"
            columns: ["to_account_id"]
            isOneToOne: false
            referencedRelation: "bank_accounts"
            referencedColumns: ["id"]
          },
        ]
      }
      bank_tx_allocations: {
        Row: {
          advance_id: string | null
          amount: number
          bill_id: string | null
          card_id: string | null
          created_at: string
          created_by: string | null
          created_record: boolean
          cross_company: boolean
          customer_id: string | null
          expense_id: string | null
          fee: number
          finance_payment_id: string | null
          id: string
          kind: string
          label: string | null
          loan_event_id: string | null
          loan_id: string | null
          note: string | null
          period: string | null
          refund_id: string | null
          target_ref: string | null
          target_source: string | null
          transaction_id: string
          vendor_id: string | null
          vendor_payment_id: string | null
        }
        ComputedFields: never
        Insert: {
          advance_id?: string | null
          amount: number
          bill_id?: string | null
          card_id?: string | null
          created_at?: string
          created_by?: string | null
          created_record?: boolean
          cross_company?: boolean
          customer_id?: string | null
          expense_id?: string | null
          fee?: number
          finance_payment_id?: string | null
          id?: string
          kind: string
          label?: string | null
          loan_event_id?: string | null
          loan_id?: string | null
          note?: string | null
          period?: string | null
          refund_id?: string | null
          target_ref?: string | null
          target_source?: string | null
          transaction_id: string
          vendor_id?: string | null
          vendor_payment_id?: string | null
        }
        Update: {
          advance_id?: string | null
          amount?: number
          bill_id?: string | null
          card_id?: string | null
          created_at?: string
          created_by?: string | null
          created_record?: boolean
          cross_company?: boolean
          customer_id?: string | null
          expense_id?: string | null
          fee?: number
          finance_payment_id?: string | null
          id?: string
          kind?: string
          label?: string | null
          loan_event_id?: string | null
          loan_id?: string | null
          note?: string | null
          period?: string | null
          refund_id?: string | null
          target_ref?: string | null
          target_source?: string | null
          transaction_id?: string
          vendor_id?: string | null
          vendor_payment_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "bank_tx_allocations_advance_id_fkey"
            columns: ["advance_id"]
            isOneToOne: false
            referencedRelation: "customer_advances"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bank_tx_allocations_bill_id_fkey"
            columns: ["bill_id"]
            isOneToOne: false
            referencedRelation: "yanmar_bills"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bank_tx_allocations_card_id_fkey"
            columns: ["card_id"]
            isOneToOne: false
            referencedRelation: "company_cards"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bank_tx_allocations_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bank_tx_allocations_loan_id_fkey"
            columns: ["loan_id"]
            isOneToOne: false
            referencedRelation: "loans"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bank_tx_allocations_transaction_id_fkey"
            columns: ["transaction_id"]
            isOneToOne: false
            referencedRelation: "bank_transactions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bank_tx_allocations_vendor_id_fkey"
            columns: ["vendor_id"]
            isOneToOne: false
            referencedRelation: "vendors"
            referencedColumns: ["id"]
          },
        ]
      }
      blade_sharpenings: {
        Row: {
          branch: string
          created_at: string
          customer_id: string | null
          customer_name: string
          id: string
          notes: string | null
          photo_paths: string[]
          quantity: number
          sheet_row_index: number | null
          sheet_synced: boolean
          status: string
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          branch?: string
          created_at?: string
          customer_id?: string | null
          customer_name: string
          id?: string
          notes?: string | null
          photo_paths?: string[]
          quantity?: number
          sheet_row_index?: number | null
          sheet_synced?: boolean
          status?: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          branch?: string
          created_at?: string
          customer_id?: string | null
          customer_name?: string
          id?: string
          notes?: string | null
          photo_paths?: string[]
          quantity?: number
          sheet_row_index?: number | null
          sheet_synced?: boolean
          status?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "blade_sharpenings_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
        ]
      }
      board_prep_templates: {
        Row: {
          items: string[]
          kind: string
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          items?: string[]
          kind: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          items?: string[]
          kind?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: []
      }
      cash_book_entries: {
        Row: {
          amount: number
          branch: string
          category: string | null
          counterparty: string | null
          created_at: string
          created_by: string | null
          created_by_name: string | null
          description: string
          direction: string
          entry_date: string
          id: string
          memo: string | null
          seq_no: number
          sheet_balance: number | null
          source: string
          source_key: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          amount: number
          branch: string
          category?: string | null
          counterparty?: string | null
          created_at?: string
          created_by?: string | null
          created_by_name?: string | null
          description: string
          direction: string
          entry_date: string
          id?: string
          memo?: string | null
          seq_no?: number
          sheet_balance?: number | null
          source?: string
          source_key?: string | null
          updated_at?: string
        }
        Update: {
          amount?: number
          branch?: string
          category?: string | null
          counterparty?: string | null
          created_at?: string
          created_by?: string | null
          created_by_name?: string | null
          description?: string
          direction?: string
          entry_date?: string
          id?: string
          memo?: string | null
          seq_no?: number
          sheet_balance?: number | null
          source?: string
          source_key?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      cash_book_settings: {
        Row: {
          branch: string
          imported_at: string | null
          imported_count: number
          imported_tab: string | null
          opening_balance: number
          opening_date: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          branch: string
          imported_at?: string | null
          imported_count?: number
          imported_tab?: string | null
          opening_balance?: number
          opening_date?: string | null
          updated_at?: string
        }
        Update: {
          branch?: string
          imported_at?: string | null
          imported_count?: number
          imported_tab?: string | null
          opening_balance?: number
          opening_date?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      chat_messages: {
        Row: {
          content: string | null
          created_at: string
          file_name: string | null
          file_path: string | null
          file_size: number | null
          id: string
          mime_type: string | null
          room_id: string
          sender_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          content?: string | null
          created_at?: string
          file_name?: string | null
          file_path?: string | null
          file_size?: number | null
          id?: string
          mime_type?: string | null
          room_id: string
          sender_id: string
          updated_at?: string
        }
        Update: {
          content?: string | null
          created_at?: string
          file_name?: string | null
          file_path?: string | null
          file_size?: number | null
          id?: string
          mime_type?: string | null
          room_id?: string
          sender_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "chat_messages_room_id_fkey"
            columns: ["room_id"]
            isOneToOne: false
            referencedRelation: "chat_rooms"
            referencedColumns: ["id"]
          },
        ]
      }
      chat_room_members: {
        Row: {
          created_at: string
          id: string
          last_read_at: string
          room_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          last_read_at?: string
          room_id: string
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          last_read_at?: string
          room_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "chat_room_members_room_id_fkey"
            columns: ["room_id"]
            isOneToOne: false
            referencedRelation: "chat_rooms"
            referencedColumns: ["id"]
          },
        ]
      }
      chat_rooms: {
        Row: {
          created_at: string
          created_by: string | null
          id: string
          last_message_at: string
          last_message_preview: string | null
          name: string | null
          related_customer_id: string | null
          related_machine_id: string | null
          room_type: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          id?: string
          last_message_at?: string
          last_message_preview?: string | null
          name?: string | null
          related_customer_id?: string | null
          related_machine_id?: string | null
          room_type?: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          id?: string
          last_message_at?: string
          last_message_preview?: string | null
          name?: string | null
          related_customer_id?: string | null
          related_machine_id?: string | null
          room_type?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "chat_rooms_related_customer_id_fkey"
            columns: ["related_customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "chat_rooms_related_machine_id_fkey"
            columns: ["related_machine_id"]
            isOneToOne: false
            referencedRelation: "machines"
            referencedColumns: ["id"]
          },
        ]
      }
      companies: {
        Row: {
          address: string | null
          biz_class: string | null
          biz_type: string | null
          business_number: string | null
          ceo_name: string | null
          company_name: string
          created_at: string
          entity_type: string | null
          fax: string | null
          id: string
          is_default: boolean
          phone: string | null
          sort_order: number
          stamp_url: string | null
          sub_business_no: string | null
          tax_email: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          address?: string | null
          biz_class?: string | null
          biz_type?: string | null
          business_number?: string | null
          ceo_name?: string | null
          company_name: string
          created_at?: string
          entity_type?: string | null
          fax?: string | null
          id?: string
          is_default?: boolean
          phone?: string | null
          sort_order?: number
          stamp_url?: string | null
          sub_business_no?: string | null
          tax_email?: string | null
          updated_at?: string
        }
        Update: {
          address?: string | null
          biz_class?: string | null
          biz_type?: string | null
          business_number?: string | null
          ceo_name?: string | null
          company_name?: string
          created_at?: string
          entity_type?: string | null
          fax?: string | null
          id?: string
          is_default?: boolean
          phone?: string | null
          sort_order?: number
          stamp_url?: string | null
          sub_business_no?: string | null
          tax_email?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      company_cards: {
        Row: {
          branch: string | null
          company_id: string | null
          created_at: string
          created_by: string | null
          holder: string | null
          id: string
          is_active: boolean
          issuer: string | null
          last4: string | null
          name: string
          notes: string | null
        }
        ComputedFields: never
        Insert: {
          branch?: string | null
          company_id?: string | null
          created_at?: string
          created_by?: string | null
          holder?: string | null
          id?: string
          is_active?: boolean
          issuer?: string | null
          last4?: string | null
          name: string
          notes?: string | null
        }
        Update: {
          branch?: string | null
          company_id?: string | null
          created_at?: string
          created_by?: string | null
          holder?: string | null
          id?: string
          is_active?: boolean
          issuer?: string | null
          last4?: string | null
          name?: string
          notes?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "company_cards_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
        ]
      }
      company_documents: {
        Row: {
          branch: string | null
          close_reason: string | null
          closed_on: string | null
          company_id: string | null
          created_at: string
          created_by: string | null
          created_by_name: string | null
          employee_id: string | null
          hold_reason: string | null
          id: string
          issued_on: string | null
          kind: string
          legal_hold: boolean
          no_expiry: boolean
          note: string | null
          notify: string[] | null
          notify_days: number
          party: string | null
          pay: boolean
          replaces: string | null
          rev: number
          secret: boolean
          title: string
          updated_at: string
          updated_by_name: string | null
          valid_until: string | null
          vehicle_id: string | null
          _doc_keep_reason: string | null
          _doc_keep_until: string | null
          _doc_level: string | null
        }
        ComputedFields: "_doc_keep_reason" | "_doc_keep_until" | "_doc_level"
        Insert: {
          branch?: string | null
          close_reason?: string | null
          closed_on?: string | null
          company_id?: string | null
          created_at?: string
          created_by?: string | null
          created_by_name?: string | null
          employee_id?: string | null
          hold_reason?: string | null
          id: string
          issued_on?: string | null
          kind: string
          legal_hold?: boolean
          no_expiry?: boolean
          note?: string | null
          notify?: string[] | null
          notify_days?: number
          party?: string | null
          pay?: boolean
          replaces?: string | null
          rev?: number
          secret?: boolean
          title: string
          updated_at?: string
          updated_by_name?: string | null
          valid_until?: string | null
          vehicle_id?: string | null
        }
        Update: {
          branch?: string | null
          close_reason?: string | null
          closed_on?: string | null
          company_id?: string | null
          created_at?: string
          created_by?: string | null
          created_by_name?: string | null
          employee_id?: string | null
          hold_reason?: string | null
          id?: string
          issued_on?: string | null
          kind?: string
          legal_hold?: boolean
          no_expiry?: boolean
          note?: string | null
          notify?: string[] | null
          notify_days?: number
          party?: string | null
          pay?: boolean
          replaces?: string | null
          rev?: number
          secret?: boolean
          title?: string
          updated_at?: string
          updated_by_name?: string | null
          valid_until?: string | null
          vehicle_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "company_documents_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "company_documents_employee_id_fkey"
            columns: ["employee_id"]
            isOneToOne: false
            referencedRelation: "employees"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "company_documents_kind_fkey"
            columns: ["kind"]
            isOneToOne: false
            referencedRelation: "doc_kinds"
            referencedColumns: ["key"]
          },
          {
            foreignKeyName: "company_documents_replaces_fkey"
            columns: ["replaces"]
            isOneToOne: false
            referencedRelation: "company_documents"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "company_documents_vehicle_id_fkey"
            columns: ["vehicle_id"]
            isOneToOne: false
            referencedRelation: "assets_vehicles"
            referencedColumns: ["id"]
          },
        ]
      }
      company_events: {
        Row: {
          branch: string | null
          created_at: string
          created_by: string | null
          created_by_name: string | null
          end_date: string
          end_time: string | null
          id: string
          kind: string
          memo: string | null
          people: string | null
          place: string | null
          start_date: string
          start_time: string | null
          title: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          branch?: string | null
          created_at?: string
          created_by?: string | null
          created_by_name?: string | null
          end_date: string
          end_time?: string | null
          id?: string
          kind?: string
          memo?: string | null
          people?: string | null
          place?: string | null
          start_date: string
          start_time?: string | null
          title: string
          updated_at?: string
        }
        Update: {
          branch?: string | null
          created_at?: string
          created_by?: string | null
          created_by_name?: string | null
          end_date?: string
          end_time?: string | null
          id?: string
          kind?: string
          memo?: string | null
          people?: string | null
          place?: string | null
          start_date?: string
          start_time?: string | null
          title?: string
          updated_at?: string
        }
        Relationships: []
      }
      company_picks: {
        Row: {
          company_id: string
          id: string
          origin: string
          picked_at: string
          picked_by_name: string | null
          ref_id: string
        }
        ComputedFields: never
        Insert: {
          company_id: string
          id?: string
          origin: string
          picked_at?: string
          picked_by_name?: string | null
          ref_id: string
        }
        Update: {
          company_id?: string
          id?: string
          origin?: string
          picked_at?: string
          picked_by_name?: string | null
          ref_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "company_picks_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
        ]
      }
      company_rules: {
        Row: {
          branch: string | null
          company_id: string
          created_at: string
          created_by_name: string | null
          id: string
          scope: string
          updated_at: string
          valid_from: string
        }
        ComputedFields: never
        Insert: {
          branch?: string | null
          company_id: string
          created_at?: string
          created_by_name?: string | null
          id?: string
          scope: string
          updated_at?: string
          valid_from?: string
        }
        Update: {
          branch?: string | null
          company_id?: string
          created_at?: string
          created_by_name?: string | null
          id?: string
          scope?: string
          updated_at?: string
          valid_from?: string
        }
        Relationships: [
          {
            foreignKeyName: "company_rules_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
        ]
      }
      company_tax_profiles: {
        Row: {
          company_id: string
          confirmed_by_name: string | null
          id: string
          rule_flags: NonNullable<Json>
          sincere_filing: boolean | null
          updated_at: string
          vat_prelim: string
          withholding: string
        }
        ComputedFields: never
        Insert: {
          company_id: string
          confirmed_by_name?: string | null
          id?: string
          rule_flags?: NonNullable<Json>
          sincere_filing?: boolean | null
          updated_at?: string
          vat_prelim?: string
          withholding?: string
        }
        Update: {
          company_id?: string
          confirmed_by_name?: string | null
          id?: string
          rule_flags?: NonNullable<Json>
          sincere_filing?: boolean | null
          updated_at?: string
          vat_prelim?: string
          withholding?: string
        }
        Relationships: [
          {
            foreignKeyName: "company_tax_profiles_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: true
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
        ]
      }
      counterparty_aliases: {
        Row: {
          alias: string
          alias_norm: string
          customer_id: string | null
          hits: number
          id: string
          last_used_at: string
          vendor_id: string | null
        }
        ComputedFields: never
        Insert: {
          alias: string
          alias_norm: string
          customer_id?: string | null
          hits?: number
          id?: string
          last_used_at?: string
          vendor_id?: string | null
        }
        Update: {
          alias?: string
          alias_norm?: string
          customer_id?: string | null
          hits?: number
          id?: string
          last_used_at?: string
          vendor_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "counterparty_aliases_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "counterparty_aliases_vendor_id_fkey"
            columns: ["vendor_id"]
            isOneToOne: false
            referencedRelation: "vendors"
            referencedColumns: ["id"]
          },
        ]
      }
      customer_advance_refunds: {
        Row: {
          advance_id: string
          amount: number
          bank_transaction_id: string | null
          created_at: string
          created_by: string | null
          created_by_name: string | null
          id: string
          method: string
          note: string | null
          refunded_on: string
        }
        ComputedFields: never
        Insert: {
          advance_id: string
          amount: number
          bank_transaction_id?: string | null
          created_at?: string
          created_by?: string | null
          created_by_name?: string | null
          id?: string
          method: string
          note?: string | null
          refunded_on: string
        }
        Update: {
          advance_id?: string
          amount?: number
          bank_transaction_id?: string | null
          created_at?: string
          created_by?: string | null
          created_by_name?: string | null
          id?: string
          method?: string
          note?: string | null
          refunded_on?: string
        }
        Relationships: [
          {
            foreignKeyName: "customer_advance_refunds_advance_id_fkey"
            columns: ["advance_id"]
            isOneToOne: false
            referencedRelation: "customer_advances"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "customer_advance_refunds_bank_transaction_id_fkey"
            columns: ["bank_transaction_id"]
            isOneToOne: false
            referencedRelation: "bank_transactions"
            referencedColumns: ["id"]
          },
        ]
      }
      customer_advances: {
        Row: {
          amount: number
          bank_deposit_id: string | null
          company_id: string | null
          created_at: string
          created_by: string | null
          created_by_name: string | null
          customer_id: string
          id: string
          machine_id: string | null
          method: string
          note: string | null
          purpose: string
          received_on: string
        }
        ComputedFields: never
        Insert: {
          amount: number
          bank_deposit_id?: string | null
          company_id?: string | null
          created_at?: string
          created_by?: string | null
          created_by_name?: string | null
          customer_id: string
          id?: string
          machine_id?: string | null
          method: string
          note?: string | null
          purpose: string
          received_on: string
        }
        Update: {
          amount?: number
          bank_deposit_id?: string | null
          company_id?: string | null
          created_at?: string
          created_by?: string | null
          created_by_name?: string | null
          customer_id?: string
          id?: string
          machine_id?: string | null
          method?: string
          note?: string | null
          purpose?: string
          received_on?: string
        }
        Relationships: [
          {
            foreignKeyName: "customer_advances_bank_deposit_id_fkey"
            columns: ["bank_deposit_id"]
            isOneToOne: false
            referencedRelation: "bank_deposits"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "customer_advances_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "customer_advances_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "customer_advances_machine_id_fkey"
            columns: ["machine_id"]
            isOneToOne: false
            referencedRelation: "machines"
            referencedColumns: ["id"]
          },
        ]
      }
      customer_drive_links: {
        Row: {
          created_at: string | null
          customer_id: string
          id: string
          label: string
          url: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string | null
          customer_id: string
          id?: string
          label: string
          url: string
        }
        Update: {
          created_at?: string | null
          customer_id?: string
          id?: string
          label?: string
          url?: string
        }
        Relationships: [
          {
            foreignKeyName: "customer_drive_links_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
        ]
      }
      customer_farm_proofs: {
        Row: {
          checked_by: string | null
          checked_by_name: string | null
          checked_on: string
          created_at: string
          customer_id: string
          id: string
          kind: string
          memo: string | null
          photo_path: string | null
          valid_until: string | null
        }
        ComputedFields: never
        Insert: {
          checked_by?: string | null
          checked_by_name?: string | null
          checked_on: string
          created_at?: string
          customer_id: string
          id?: string
          kind: string
          memo?: string | null
          photo_path?: string | null
          valid_until?: string | null
        }
        Update: {
          checked_by?: string | null
          checked_by_name?: string | null
          checked_on?: string
          created_at?: string
          customer_id?: string
          id?: string
          kind?: string
          memo?: string | null
          photo_path?: string | null
          valid_until?: string | null
        }
        Relationships: []
      }
      customer_favorites: {
        Row: {
          created_at: string
          customer_id: string
          note: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          customer_id: string
          note?: string | null
          user_id?: string
        }
        Update: {
          created_at?: string
          customer_id?: string
          note?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "customer_favorites_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
        ]
      }
      customer_legacy_codes: {
        Row: {
          book: string
          code: string
          created_at: string
          customer_id: string
          legacy_name: string | null
        }
        ComputedFields: never
        Insert: {
          book: string
          code: string
          created_at?: string
          customer_id: string
          legacy_name?: string | null
        }
        Update: {
          book?: string
          code?: string
          created_at?: string
          customer_id?: string
          legacy_name?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "customer_legacy_codes_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
        ]
      }
      customer_merge_log: {
        Row: {
          created_at: string
          dst_id: string
          id: string
          merged_by: string | null
          moved: NonNullable<Json>
          reason: string | null
          src_id: string
          src_row: NonNullable<Json>
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          dst_id: string
          id?: string
          merged_by?: string | null
          moved: NonNullable<Json>
          reason?: string | null
          src_id: string
          src_row: NonNullable<Json>
        }
        Update: {
          created_at?: string
          dst_id?: string
          id?: string
          merged_by?: string | null
          moved?: NonNullable<Json>
          reason?: string | null
          src_id?: string
          src_row?: NonNullable<Json>
        }
        Relationships: []
      }
      customer_private: {
        Row: {
          customer_id: string
          purpose: string | null
          purpose_by_name: string | null
          purpose_on: string | null
          resident_enc: string | null
          resident_masked: string | null
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          customer_id: string
          purpose?: string | null
          purpose_by_name?: string | null
          purpose_on?: string | null
          resident_enc?: string | null
          resident_masked?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          customer_id?: string
          purpose?: string | null
          purpose_by_name?: string | null
          purpose_on?: string | null
          resident_enc?: string | null
          resident_masked?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "customer_private_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: true
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
        ]
      }
      customer_private_access_log: {
        Row: {
          action: string
          at: string
          customer_id: string | null
          id: number
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          action: string
          at?: string
          customer_id?: string | null
          id?: number
          user_id?: string | null
        }
        Update: {
          action?: string
          at?: string
          customer_id?: string | null
          id?: number
          user_id?: string | null
        }
        Relationships: []
      }
      customer_relations: {
        Row: {
          a_role: string
          b_role: string
          created_at: string
          created_by: string | null
          customer_a: string
          customer_b: string
          id: string
          note: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          a_role?: string
          b_role?: string
          created_at?: string
          created_by?: string | null
          customer_a: string
          customer_b: string
          id?: string
          note?: string | null
          updated_at?: string
        }
        Update: {
          a_role?: string
          b_role?: string
          created_at?: string
          created_by?: string | null
          customer_a?: string
          customer_b?: string
          id?: string
          note?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "customer_relations_customer_a_fkey"
            columns: ["customer_a"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "customer_relations_customer_b_fkey"
            columns: ["customer_b"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
        ]
      }
      customers: {
        Row: {
          account_branch: string | null
          account_kind: string | null
          address: string | null
          address_detail: string | null
          bill_to: string | null
          branch: string | null
          business_number: string | null
          created_at: string
          email: string | null
          grade: string | null
          id: string
          legacy_code: string | null
          name: string
          notes: string | null
          phone: string
          phone2: string | null
          search_vec: unknown
          tax_type: string
          updated_at: string
          updated_by: string | null
          user_id: string | null
          zip_code: string | null
        }
        ComputedFields: never
        Insert: {
          account_branch?: string | null
          account_kind?: string | null
          address?: string | null
          address_detail?: string | null
          bill_to?: string | null
          branch?: string | null
          business_number?: string | null
          created_at?: string
          email?: string | null
          grade?: string | null
          id?: string
          legacy_code?: string | null
          name: string
          notes?: string | null
          phone: string
          phone2?: string | null
          search_vec?: unknown
          tax_type?: string
          updated_at?: string
          updated_by?: string | null
          user_id?: string | null
          zip_code?: string | null
        }
        Update: {
          account_branch?: string | null
          account_kind?: string | null
          address?: string | null
          address_detail?: string | null
          bill_to?: string | null
          branch?: string | null
          business_number?: string | null
          created_at?: string
          email?: string | null
          grade?: string | null
          id?: string
          legacy_code?: string | null
          name?: string
          notes?: string | null
          phone?: string
          phone2?: string | null
          search_vec?: unknown
          tax_type?: string
          updated_at?: string
          updated_by?: string | null
          user_id?: string | null
          zip_code?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "customers_bill_to_fkey"
            columns: ["bill_to"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
        ]
      }
      debt_events: {
        Row: {
          amount: number | null
          claim_keys: string[] | null
          created_at: string
          created_by: string | null
          created_by_name: string | null
          customer_id: string
          id: string
          kind: string
          note: string | null
          on_date: string
          promised_on: string | null
          proof: string
          ref_no: string | null
        }
        ComputedFields: never
        Insert: {
          amount?: number | null
          claim_keys?: string[] | null
          created_at?: string
          created_by?: string | null
          created_by_name?: string | null
          customer_id: string
          id?: string
          kind: string
          note?: string | null
          on_date: string
          promised_on?: string | null
          proof?: string
          ref_no?: string | null
        }
        Update: {
          amount?: number | null
          claim_keys?: string[] | null
          created_at?: string
          created_by?: string | null
          created_by_name?: string | null
          customer_id?: string
          id?: string
          kind?: string
          note?: string | null
          on_date?: string
          promised_on?: string | null
          proof?: string
          ref_no?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "debt_events_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
        ]
      }
      deleted_rows: {
        Row: {
          data: NonNullable<Json>
          deleted_at: string
          deleted_by: string | null
          id: number
          legacy: boolean
          restored_at: string | null
          restored_by: string | null
          row_id: string | null
          table_name: string
          tx: number
        }
        ComputedFields: never
        Insert: {
          data: NonNullable<Json>
          deleted_at?: string
          deleted_by?: string | null
          id?: number
          legacy?: boolean
          restored_at?: string | null
          restored_by?: string | null
          row_id?: string | null
          table_name: string
          tx?: number
        }
        Update: {
          data?: NonNullable<Json>
          deleted_at?: string
          deleted_by?: string | null
          id?: number
          legacy?: boolean
          restored_at?: string | null
          restored_by?: string | null
          row_id?: string | null
          table_name?: string
          tx?: number
        }
        Relationships: []
      }
      deposit_sms_inbox: {
        Row: {
          body_keys: string | null
          content_type: string | null
          deposit_id: string | null
          id: string
          raw_text: string | null
          received_at: string
          result: string
        }
        ComputedFields: never
        Insert: {
          body_keys?: string | null
          content_type?: string | null
          deposit_id?: string | null
          id?: string
          raw_text?: string | null
          received_at?: string
          result: string
        }
        Update: {
          body_keys?: string | null
          content_type?: string | null
          deposit_id?: string | null
          id?: string
          raw_text?: string | null
          received_at?: string
          result?: string
        }
        Relationships: [
          {
            foreignKeyName: "deposit_sms_inbox_deposit_id_fkey"
            columns: ["deposit_id"]
            isOneToOne: false
            referencedRelation: "bank_deposits"
            referencedColumns: ["id"]
          },
        ]
      }
      deposit_sms_settings: {
        Row: {
          id: boolean
          token: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          id?: boolean
          token?: string
          updated_at?: string
        }
        Update: {
          id?: boolean
          token?: string
          updated_at?: string
        }
        Relationships: []
      }
      diagram_books: {
        Row: {
          book_no: string
          created_at: string
          created_by: string | null
          models: string[]
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          book_no: string
          created_at?: string
          created_by?: string | null
          models?: string[]
          updated_at?: string
        }
        Update: {
          book_no?: string
          created_at?: string
          created_by?: string | null
          models?: string[]
          updated_at?: string
        }
        Relationships: []
      }
      diagram_fill_log: {
        Row: {
          added: string[]
          created_at: string
          created_by: string | null
          diagram_id: string
          id: number
          old_sheet: NonNullable<Json>
          old_spots: NonNullable<Json>
        }
        ComputedFields: never
        Insert: {
          added?: string[]
          created_at?: string
          created_by?: string | null
          diagram_id: string
          id?: never
          old_sheet: NonNullable<Json>
          old_spots: NonNullable<Json>
        }
        Update: {
          added?: string[]
          created_at?: string
          created_by?: string | null
          diagram_id?: string
          id?: never
          old_sheet?: NonNullable<Json>
          old_spots?: NonNullable<Json>
        }
        Relationships: []
      }
      diagram_hotspots: {
        Row: {
          callout_no: string | null
          created_at: string
          diagram_id: string
          fitment: Json | null
          h: number
          id: string
          notes: string | null
          part_code: string
          part_name: string | null
          target_diagram_id: string | null
          w: number
          x: number
          y: number
        }
        ComputedFields: never
        Insert: {
          callout_no?: string | null
          created_at?: string
          diagram_id: string
          fitment?: Json | null
          h: number
          id?: string
          notes?: string | null
          part_code: string
          part_name?: string | null
          target_diagram_id?: string | null
          w: number
          x: number
          y: number
        }
        Update: {
          callout_no?: string | null
          created_at?: string
          diagram_id?: string
          fitment?: Json | null
          h?: number
          id?: string
          notes?: string | null
          part_code?: string
          part_name?: string | null
          target_diagram_id?: string | null
          w?: number
          x?: number
          y?: number
        }
        Relationships: [
          {
            foreignKeyName: "diagram_hotspots_diagram_id_fkey"
            columns: ["diagram_id"]
            isOneToOne: false
            referencedRelation: "diagrams"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "diagram_hotspots_target_diagram_id_fkey"
            columns: ["target_diagram_id"]
            isOneToOne: false
            referencedRelation: "diagrams"
            referencedColumns: ["id"]
          },
        ]
      }
      diagram_trash: {
        Row: {
          deleted_at: string
          deleted_by: string | null
          deleted_by_name: string | null
          diagram_id: string
          estimate_items: string[]
          hotspots: NonNullable<Json>
          id: string
          image_path: string | null
          inbound: NonNullable<Json>
          kind: string | null
          marks: NonNullable<Json>
          model_name: string | null
          row_data: NonNullable<Json>
          title: string | null
        }
        ComputedFields: never
        Insert: {
          deleted_at?: string
          deleted_by?: string | null
          deleted_by_name?: string | null
          diagram_id: string
          estimate_items?: string[]
          hotspots?: NonNullable<Json>
          id?: string
          image_path?: string | null
          inbound?: NonNullable<Json>
          kind?: string | null
          marks?: NonNullable<Json>
          model_name?: string | null
          row_data: NonNullable<Json>
          title?: string | null
        }
        Update: {
          deleted_at?: string
          deleted_by?: string | null
          deleted_by_name?: string | null
          diagram_id?: string
          estimate_items?: string[]
          hotspots?: NonNullable<Json>
          id?: string
          image_path?: string | null
          inbound?: NonNullable<Json>
          kind?: string | null
          marks?: NonNullable<Json>
          model_name?: string | null
          row_data?: NonNullable<Json>
          title?: string | null
        }
        Relationships: []
      }
      diagrams: {
        Row: {
          catalog_edition: string | null
          created_at: string
          created_by: string | null
          id: string
          image_path: string
          kind: string
          machine_type: string | null
          manufacturer: string
          model_name: string | null
          notes: string | null
          serial_end: string | null
          serial_start: string | null
          sort_order: number
          title: string
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          catalog_edition?: string | null
          created_at?: string
          created_by?: string | null
          id?: string
          image_path: string
          kind?: string
          machine_type?: string | null
          manufacturer?: string
          model_name?: string | null
          notes?: string | null
          serial_end?: string | null
          serial_start?: string | null
          sort_order?: number
          title: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          catalog_edition?: string | null
          created_at?: string
          created_by?: string | null
          id?: string
          image_path?: string
          kind?: string
          machine_type?: string | null
          manufacturer?: string
          model_name?: string | null
          notes?: string | null
          serial_end?: string | null
          serial_start?: string | null
          sort_order?: number
          title?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: []
      }
      doc_files: {
        Row: {
          added_at: string
          added_by_name: string | null
          id: string
          mime: string | null
          name: string
          owner_id: string
          owner_type: string
          path: string
          size: number | null
          sort: number
        }
        ComputedFields: never
        Insert: {
          added_at?: string
          added_by_name?: string | null
          id?: string
          mime?: string | null
          name?: string
          owner_id: string
          owner_type: string
          path: string
          size?: number | null
          sort?: number
        }
        Update: {
          added_at?: string
          added_by_name?: string | null
          id?: string
          mime?: string | null
          name?: string
          owner_id?: string
          owner_type?: string
          path?: string
          size?: number | null
          sort?: number
        }
        Relationships: []
      }
      doc_kinds: {
        Row: {
          category: string
          checked: string
          first_fill: boolean
          has_expiry: boolean
          hint: string
          is_active: boolean
          keep_basis: string
          keep_from: string
          keep_years: number | null
          key: string
          notify_days: number
          sort: number
          source_url: string | null
          title: string
          who: string
        }
        ComputedFields: never
        Insert: {
          category: string
          checked?: string
          first_fill?: boolean
          has_expiry?: boolean
          hint?: string
          is_active?: boolean
          keep_basis?: string
          keep_from?: string
          keep_years?: number | null
          key: string
          notify_days?: number
          sort?: number
          source_url?: string | null
          title: string
          who?: string
        }
        Update: {
          category?: string
          checked?: string
          first_fill?: boolean
          has_expiry?: boolean
          hint?: string
          is_active?: boolean
          keep_basis?: string
          keep_from?: string
          keep_years?: number | null
          key?: string
          notify_days?: number
          sort?: number
          source_url?: string | null
          title?: string
          who?: string
        }
        Relationships: []
      }
      doc_log: {
        Row: {
          action: string
          actor: string | null
          actor_name: string | null
          at: string
          detail: string | null
          id: number
          owner_id: string | null
          owner_type: string
          title: string
        }
        ComputedFields: never
        Insert: {
          action: string
          actor?: string | null
          actor_name?: string | null
          at?: string
          detail?: string | null
          id?: never
          owner_id?: string | null
          owner_type: string
          title?: string
        }
        Update: {
          action?: string
          actor?: string | null
          actor_name?: string | null
          at?: string
          detail?: string | null
          id?: never
          owner_id?: string | null
          owner_type?: string
          title?: string
        }
        Relationships: []
      }
      doc_templates: {
        Row: {
          body: string
          created_at: string
          created_by_name: string | null
          fields: NonNullable<Json>
          hint: string
          id: string
          is_active: boolean
          keep_basis: string
          keep_from: string
          keep_years: number | null
          key: string
          law: string
          paper_only: boolean
          reviewed_by: string | null
          reviewed_on: string | null
          reviewer: string
          sort: number
          source_url: string | null
          title: string
          version: number
          who: string
        }
        ComputedFields: never
        Insert: {
          body: string
          created_at?: string
          created_by_name?: string | null
          fields?: NonNullable<Json>
          hint?: string
          id?: string
          is_active?: boolean
          keep_basis?: string
          keep_from?: string
          keep_years?: number | null
          key: string
          law?: string
          paper_only?: boolean
          reviewed_by?: string | null
          reviewed_on?: string | null
          reviewer?: string
          sort?: number
          source_url?: string | null
          title: string
          version: number
          who: string
        }
        Update: {
          body?: string
          created_at?: string
          created_by_name?: string | null
          fields?: NonNullable<Json>
          hint?: string
          id?: string
          is_active?: boolean
          keep_basis?: string
          keep_from?: string
          keep_years?: number | null
          key?: string
          law?: string
          paper_only?: boolean
          reviewed_by?: string | null
          reviewed_on?: string | null
          reviewer?: string
          sort?: number
          source_url?: string | null
          title?: string
          version?: number
          who?: string
        }
        Relationships: []
      }
      documents: {
        Row: {
          amount: number | null
          created_at: string
          created_by: string | null
          customer_id: string | null
          doc_type: string
          file_url: string | null
          id: string
          issued_date: string
          machine_id: string | null
          notes: string | null
          status: string
          title: string
          valid_until: string | null
        }
        ComputedFields: never
        Insert: {
          amount?: number | null
          created_at?: string
          created_by?: string | null
          customer_id?: string | null
          doc_type?: string
          file_url?: string | null
          id?: string
          issued_date?: string
          machine_id?: string | null
          notes?: string | null
          status?: string
          title: string
          valid_until?: string | null
        }
        Update: {
          amount?: number | null
          created_at?: string
          created_by?: string | null
          customer_id?: string | null
          doc_type?: string
          file_url?: string | null
          id?: string
          issued_date?: string
          machine_id?: string | null
          notes?: string | null
          status?: string
          title?: string
          valid_until?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "documents_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "documents_machine_id_fkey"
            columns: ["machine_id"]
            isOneToOne: false
            referencedRelation: "machines"
            referencedColumns: ["id"]
          },
        ]
      }
      due_alerts: {
        Row: {
          delivered: number
          due_on: string
          error: string | null
          sent_at: string
          source: string
          source_id: string
          stage: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          delivered?: number
          due_on: string
          error?: string | null
          sent_at?: string
          source: string
          source_id: string
          stage: string
          user_id: string
        }
        Update: {
          delivered?: number
          due_on?: string
          error?: string | null
          sent_at?: string
          source?: string
          source_id?: string
          stage?: string
          user_id?: string
        }
        Relationships: []
      }
      due_items: {
        Row: {
          amount: number | null
          area: string
          audience: string
          bank_transaction_id: string | null
          company_id: string | null
          created_at: string
          created_by: string | null
          created_by_name: string | null
          done_by_name: string | null
          done_note: string | null
          done_on: string | null
          due_on: string
          flow_key: string | null
          id: string
          legal_on: string
          moves: NonNullable<Json>
          note: string | null
          notify_days: number
          people: string[] | null
          repeat: string | null
          repeat_day: number | null
          rolled_from: string | null
          rule_key: string | null
          series_id: string | null
          shift: boolean
          status: string
          title: string
          updated_at: string
          url: string | null
        }
        ComputedFields: never
        Insert: {
          amount?: number | null
          area: string
          audience: string
          bank_transaction_id?: string | null
          company_id?: string | null
          created_at?: string
          created_by?: string | null
          created_by_name?: string | null
          done_by_name?: string | null
          done_note?: string | null
          done_on?: string | null
          due_on: string
          flow_key?: string | null
          id?: string
          legal_on: string
          moves?: NonNullable<Json>
          note?: string | null
          notify_days?: number
          people?: string[] | null
          repeat?: string | null
          repeat_day?: number | null
          rolled_from?: string | null
          rule_key?: string | null
          series_id?: string | null
          shift?: boolean
          status?: string
          title: string
          updated_at?: string
          url?: string | null
        }
        Update: {
          amount?: number | null
          area?: string
          audience?: string
          bank_transaction_id?: string | null
          company_id?: string | null
          created_at?: string
          created_by?: string | null
          created_by_name?: string | null
          done_by_name?: string | null
          done_note?: string | null
          done_on?: string | null
          due_on?: string
          flow_key?: string | null
          id?: string
          legal_on?: string
          moves?: NonNullable<Json>
          note?: string | null
          notify_days?: number
          people?: string[] | null
          repeat?: string | null
          repeat_day?: number | null
          rolled_from?: string | null
          rule_key?: string | null
          series_id?: string | null
          shift?: boolean
          status?: string
          title?: string
          updated_at?: string
          url?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "due_items_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "due_items_rule_key_fkey"
            columns: ["rule_key"]
            isOneToOne: false
            referencedRelation: "due_rules"
            referencedColumns: ["key"]
          },
        ]
      }
      due_prefs: {
        Row: {
          digest: boolean
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          digest?: boolean
          updated_at?: string
          user_id: string
        }
        Update: {
          digest?: boolean
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      due_rules: {
        Row: {
          area: string
          audience: string
          changed_by_name: string | null
          checked_on: string | null
          covered_by: string[]
          day: number
          ends_on: string | null
          entity_types: string[] | null
          flow_key: string | null
          hint: string | null
          is_active: boolean
          key: string
          law: string | null
          months: number[]
          notify_days: number
          pick_one: string | null
          shift: boolean
          sort: number
          source_url: string | null
          starts_on: string | null
          title: string
          updated_at: string
          url: string | null
        }
        ComputedFields: never
        Insert: {
          area: string
          audience: string
          changed_by_name?: string | null
          checked_on?: string | null
          covered_by?: string[]
          day: number
          ends_on?: string | null
          entity_types?: string[] | null
          flow_key?: string | null
          hint?: string | null
          is_active?: boolean
          key: string
          law?: string | null
          months: number[]
          notify_days?: number
          pick_one?: string | null
          shift?: boolean
          sort?: number
          source_url?: string | null
          starts_on?: string | null
          title: string
          updated_at?: string
          url?: string | null
        }
        Update: {
          area?: string
          audience?: string
          changed_by_name?: string | null
          checked_on?: string | null
          covered_by?: string[]
          day?: number
          ends_on?: string | null
          entity_types?: string[] | null
          flow_key?: string | null
          hint?: string | null
          is_active?: boolean
          key?: string
          law?: string | null
          months?: number[]
          notify_days?: number
          pick_one?: string | null
          shift?: boolean
          sort?: number
          source_url?: string | null
          starts_on?: string | null
          title?: string
          updated_at?: string
          url?: string | null
        }
        Relationships: []
      }
      due_sources: {
        Row: {
          is_active: boolean
          key: string
          sort: number
        }
        ComputedFields: never
        Insert: {
          is_active?: boolean
          key: string
          sort?: number
        }
        Update: {
          is_active?: boolean
          key?: string
          sort?: number
        }
        Relationships: []
      }
      employee_pay_accounts: {
        Row: {
          account_enc: string
          account_masked: string
          bank_name: string
          employee_id: string
          holder: string
          updated_at: string
          updated_by_name: string | null
        }
        ComputedFields: never
        Insert: {
          account_enc: string
          account_masked: string
          bank_name: string
          employee_id: string
          holder: string
          updated_at?: string
          updated_by_name?: string | null
        }
        Update: {
          account_enc?: string
          account_masked?: string
          bank_name?: string
          employee_id?: string
          holder?: string
          updated_at?: string
          updated_by_name?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "employee_pay_accounts_employee_id_fkey"
            columns: ["employee_id"]
            isOneToOne: true
            referencedRelation: "employees"
            referencedColumns: ["id"]
          },
        ]
      }
      employee_pay_terms: {
        Row: {
          base_pay: number
          children_8_20: number
          children_u6: number
          company_id: string
          created_by_name: string | null
          dependents: number
          ei_on: boolean
          employee_id: string
          fixed_ot_hours: number
          fixed_ot_pay: number
          hi_base: number | null
          hi_on: boolean
          id: string
          items: NonNullable<Json>
          job: string
          kind: string
          min_wage_note: string | null
          monthly_hours: number
          note: string | null
          np_base: number | null
          np_on: boolean
          old_hourly: number
          overtime: boolean
          starts_on: string
          updated_at: string
          wc_on: boolean
        }
        ComputedFields: never
        Insert: {
          base_pay: number
          children_8_20?: number
          children_u6?: number
          company_id: string
          created_by_name?: string | null
          dependents?: number
          ei_on?: boolean
          employee_id: string
          fixed_ot_hours?: number
          fixed_ot_pay?: number
          hi_base?: number | null
          hi_on?: boolean
          id?: string
          items?: NonNullable<Json>
          job: string
          kind?: string
          min_wage_note?: string | null
          monthly_hours?: number
          note?: string | null
          np_base?: number | null
          np_on?: boolean
          old_hourly?: number
          overtime?: boolean
          starts_on: string
          updated_at?: string
          wc_on?: boolean
        }
        Update: {
          base_pay?: number
          children_8_20?: number
          children_u6?: number
          company_id?: string
          created_by_name?: string | null
          dependents?: number
          ei_on?: boolean
          employee_id?: string
          fixed_ot_hours?: number
          fixed_ot_pay?: number
          hi_base?: number | null
          hi_on?: boolean
          id?: string
          items?: NonNullable<Json>
          job?: string
          kind?: string
          min_wage_note?: string | null
          monthly_hours?: number
          note?: string | null
          np_base?: number | null
          np_on?: boolean
          old_hourly?: number
          overtime?: boolean
          starts_on?: string
          updated_at?: string
          wc_on?: boolean
        }
        Relationships: [
          {
            foreignKeyName: "employee_pay_terms_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "employee_pay_terms_employee_id_fkey"
            columns: ["employee_id"]
            isOneToOne: false
            referencedRelation: "employees"
            referencedColumns: ["id"]
          },
        ]
      }
      employee_permissions: {
        Row: {
          employee_id: string
          id: string
          is_allowed: boolean
          permission_key: string
        }
        ComputedFields: never
        Insert: {
          employee_id: string
          id?: string
          is_allowed?: boolean
          permission_key: string
        }
        Update: {
          employee_id?: string
          id?: string
          is_allowed?: boolean
          permission_key?: string
        }
        Relationships: []
      }
      employee_private: {
        Row: {
          employee_id: string
          resident_enc: string
          resident_masked: string
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          employee_id: string
          resident_enc: string
          resident_masked: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          employee_id?: string
          resident_enc?: string
          resident_masked?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: []
      }
      employee_private_access_log: {
        Row: {
          action: string
          at: string
          employee_id: string
          id: string
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          action: string
          at?: string
          employee_id: string
          id?: string
          user_id?: string | null
        }
        Update: {
          action?: string
          at?: string
          employee_id?: string
          id?: string
          user_id?: string | null
        }
        Relationships: []
      }
      employees: {
        Row: {
          address: string | null
          birth_date: string | null
          branch: string | null
          company_id: string | null
          created_at: string | null
          emergency_contact: string | null
          employment_type: string | null
          id: string
          is_active: boolean
          join_date: string | null
          name: string
          notes: string | null
          overtime_hourly_rate: number | null
          phone: string | null
          position: string | null
          resident_number: string | null
          resigned_at: string | null
          salary: number | null
          team: string | null
          updated_at: string
          updated_by: string | null
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          address?: string | null
          birth_date?: string | null
          branch?: string | null
          company_id?: string | null
          created_at?: string | null
          emergency_contact?: string | null
          employment_type?: string | null
          id?: string
          is_active?: boolean
          join_date?: string | null
          name: string
          notes?: string | null
          overtime_hourly_rate?: number | null
          phone?: string | null
          position?: string | null
          resident_number?: string | null
          resigned_at?: string | null
          salary?: number | null
          team?: string | null
          updated_at?: string
          updated_by?: string | null
          user_id?: string | null
        }
        Update: {
          address?: string | null
          birth_date?: string | null
          branch?: string | null
          company_id?: string | null
          created_at?: string | null
          emergency_contact?: string | null
          employment_type?: string | null
          id?: string
          is_active?: boolean
          join_date?: string | null
          name?: string
          notes?: string | null
          overtime_hourly_rate?: number | null
          phone?: string | null
          position?: string | null
          resident_number?: string | null
          resigned_at?: string | null
          salary?: number | null
          team?: string | null
          updated_at?: string
          updated_by?: string | null
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "employees_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
        ]
      }
      error_code_catalog: {
        Row: {
          cause: string | null
          code: string
          controller: string | null
          created_at: string
          id: string
          machine_types: string[]
          part: string | null
          part_codes: string[]
          recovery: string | null
          remedy: string | null
          series: string
          sort_order: number
          source: string
          source_url: string | null
          symptom: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          cause?: string | null
          code: string
          controller?: string | null
          created_at?: string
          id?: string
          machine_types?: string[]
          part?: string | null
          part_codes?: string[]
          recovery?: string | null
          remedy?: string | null
          series: string
          sort_order?: number
          source: string
          source_url?: string | null
          symptom?: string | null
          updated_at?: string
        }
        Update: {
          cause?: string | null
          code?: string
          controller?: string | null
          created_at?: string
          id?: string
          machine_types?: string[]
          part?: string | null
          part_codes?: string[]
          recovery?: string | null
          remedy?: string | null
          series?: string
          sort_order?: number
          source?: string
          source_url?: string | null
          symptom?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      error_code_comments: {
        Row: {
          author_name: string | null
          body: string
          created_at: string
          id: string
          record_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          author_name?: string | null
          body: string
          created_at?: string
          id?: string
          record_id: string
          user_id?: string
        }
        Update: {
          author_name?: string | null
          body?: string
          created_at?: string
          id?: string
          record_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "error_code_comments_record_id_fkey"
            columns: ["record_id"]
            isOneToOne: false
            referencedRelation: "repair_error_codes"
            referencedColumns: ["id"]
          },
        ]
      }
      error_code_votes: {
        Row: {
          created_at: string
          helpful: boolean
          record_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          helpful: boolean
          record_id: string
          user_id?: string
        }
        Update: {
          created_at?: string
          helpful?: boolean
          record_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "error_code_votes_record_id_fkey"
            columns: ["record_id"]
            isOneToOne: false
            referencedRelation: "repair_error_codes"
            referencedColumns: ["id"]
          },
        ]
      }
      expenses: {
        Row: {
          amount: number
          bank_account_id: string | null
          bank_transaction_id: string | null
          branch: string | null
          business_number: string | null
          card_id: string | null
          category: string
          created_at: string
          created_by: string | null
          description: string
          expense_date: string
          guests: string | null
          id: string
          no_deduct_reason: string | null
          notes: string | null
          payment_method: string | null
          proof_checked_by: string | null
          proof_type: string | null
          quantity: number | null
          receipt_group: string | null
          receipt_path: string | null
          source: string
          unit_price: number | null
          updated_at: string
          used_by: string | null
          vat: number | null
          vat_deductible: boolean | null
          vendor: string | null
        }
        ComputedFields: never
        Insert: {
          amount?: number
          bank_account_id?: string | null
          bank_transaction_id?: string | null
          branch?: string | null
          business_number?: string | null
          card_id?: string | null
          category?: string
          created_at?: string
          created_by?: string | null
          description?: string
          expense_date?: string
          guests?: string | null
          id?: string
          no_deduct_reason?: string | null
          notes?: string | null
          payment_method?: string | null
          proof_checked_by?: string | null
          proof_type?: string | null
          quantity?: number | null
          receipt_group?: string | null
          receipt_path?: string | null
          source?: string
          unit_price?: number | null
          updated_at?: string
          used_by?: string | null
          vat?: number | null
          vat_deductible?: boolean | null
          vendor?: string | null
        }
        Update: {
          amount?: number
          bank_account_id?: string | null
          bank_transaction_id?: string | null
          branch?: string | null
          business_number?: string | null
          card_id?: string | null
          category?: string
          created_at?: string
          created_by?: string | null
          description?: string
          expense_date?: string
          guests?: string | null
          id?: string
          no_deduct_reason?: string | null
          notes?: string | null
          payment_method?: string | null
          proof_checked_by?: string | null
          proof_type?: string | null
          quantity?: number | null
          receipt_group?: string | null
          receipt_path?: string | null
          source?: string
          unit_price?: number | null
          updated_at?: string
          used_by?: string | null
          vat?: number | null
          vat_deductible?: boolean | null
          vendor?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "expenses_bank_account_id_fkey"
            columns: ["bank_account_id"]
            isOneToOne: false
            referencedRelation: "bank_accounts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "expenses_bank_transaction_id_fkey"
            columns: ["bank_transaction_id"]
            isOneToOne: false
            referencedRelation: "bank_transactions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "expenses_card_id_fkey"
            columns: ["card_id"]
            isOneToOne: false
            referencedRelation: "company_cards"
            referencedColumns: ["id"]
          },
        ]
      }
      finance_payments: {
        Row: {
          advance_id: string | null
          amount: number
          bank_account: string | null
          batch_id: string | null
          created_at: string
          created_by: string | null
          finance_id: string
          id: string
          is_discount: boolean
          method: string | null
          notes: string | null
          origin_id: string | null
          origin_type: string | null
          paid_date: string
        }
        ComputedFields: never
        Insert: {
          advance_id?: string | null
          amount: number
          bank_account?: string | null
          batch_id?: string | null
          created_at?: string
          created_by?: string | null
          finance_id: string
          id?: string
          is_discount?: boolean
          method?: string | null
          notes?: string | null
          origin_id?: string | null
          origin_type?: string | null
          paid_date?: string
        }
        Update: {
          advance_id?: string | null
          amount?: number
          bank_account?: string | null
          batch_id?: string | null
          created_at?: string
          created_by?: string | null
          finance_id?: string
          id?: string
          is_discount?: boolean
          method?: string | null
          notes?: string | null
          origin_id?: string | null
          origin_type?: string | null
          paid_date?: string
        }
        Relationships: [
          {
            foreignKeyName: "finance_payments_finance_id_fkey"
            columns: ["finance_id"]
            isOneToOne: false
            referencedRelation: "finance_records"
            referencedColumns: ["id"]
          },
        ]
      }
      finance_records: {
        Row: {
          amount: number
          assignee: string | null
          created_at: string
          created_by: string | null
          customer_id: string | null
          document_id: string | null
          due_date: string | null
          id: string
          is_paid: boolean
          merged_into: string | null
          mj_balance: number | null
          notes: string | null
          paid_amount: number
          paid_date: string | null
          record_type: string
          source_id: string | null
          source_type: string
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          amount?: number
          assignee?: string | null
          created_at?: string
          created_by?: string | null
          customer_id?: string | null
          document_id?: string | null
          due_date?: string | null
          id?: string
          is_paid?: boolean
          merged_into?: string | null
          mj_balance?: number | null
          notes?: string | null
          paid_amount?: number
          paid_date?: string | null
          record_type?: string
          source_id?: string | null
          source_type?: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          amount?: number
          assignee?: string | null
          created_at?: string
          created_by?: string | null
          customer_id?: string | null
          document_id?: string | null
          due_date?: string | null
          id?: string
          is_paid?: boolean
          merged_into?: string | null
          mj_balance?: number | null
          notes?: string | null
          paid_amount?: number
          paid_date?: string | null
          record_type?: string
          source_id?: string | null
          source_type?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "finance_records_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "finance_records_document_id_fkey"
            columns: ["document_id"]
            isOneToOne: false
            referencedRelation: "documents"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "finance_records_merged_into_fkey"
            columns: ["merged_into"]
            isOneToOne: false
            referencedRelation: "finance_records"
            referencedColumns: ["id"]
          },
        ]
      }
      fingerprint_days: {
        Row: {
          branch: string
          employee_name: string
          id: string
          imported_at: string
          imported_by: string | null
          source_file: string | null
          stamps: string[]
          work_date: string
        }
        ComputedFields: never
        Insert: {
          branch: string
          employee_name: string
          id?: string
          imported_at?: string
          imported_by?: string | null
          source_file?: string | null
          stamps?: string[]
          work_date: string
        }
        Update: {
          branch?: string
          employee_name?: string
          id?: string
          imported_at?: string
          imported_by?: string | null
          source_file?: string | null
          stamps?: string[]
          work_date?: string
        }
        Relationships: []
      }
      fingerprint_fixes: {
        Row: {
          employee_name: string
          fixed_at: string
          fixed_by: string | null
          id: string
          in_at: string
          note: string | null
          out_at: string
          work_date: string
        }
        ComputedFields: never
        Insert: {
          employee_name: string
          fixed_at?: string
          fixed_by?: string | null
          id?: string
          in_at: string
          note?: string | null
          out_at: string
          work_date: string
        }
        Update: {
          employee_name?: string
          fixed_at?: string
          fixed_by?: string | null
          id?: string
          in_at?: string
          note?: string | null
          out_at?: string
          work_date?: string
        }
        Relationships: []
      }
      fingerprint_names: {
        Row: {
          branch: string
          employee_id: string | null
          fp_name: string
          ignored: boolean
          set_at: string
          set_by_name: string | null
        }
        ComputedFields: never
        Insert: {
          branch: string
          employee_id?: string | null
          fp_name: string
          ignored?: boolean
          set_at?: string
          set_by_name?: string | null
        }
        Update: {
          branch?: string
          employee_id?: string | null
          fp_name?: string
          ignored?: boolean
          set_at?: string
          set_by_name?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "fingerprint_names_employee_id_fkey"
            columns: ["employee_id"]
            isOneToOne: false
            referencedRelation: "employees"
            referencedColumns: ["id"]
          },
        ]
      }
      fixed_assets: {
        Row: {
          acquired_on: string
          branch: string | null
          category: string
          company_id: string | null
          confirmed: boolean
          cost: number
          created_at: string
          created_by: string | null
          deleted_at: string | null
          disposed_amount: number | null
          disposed_on: string | null
          id: string
          life_years: number | null
          memo: string | null
          method: string
          name: string
          opening_accumulated: number
          opening_on: string | null
          rate: number | null
          source_id: string | null
          source_table: string | null
          updated_at: string
          updated_by_name: string | null
        }
        ComputedFields: never
        Insert: {
          acquired_on: string
          branch?: string | null
          category: string
          company_id?: string | null
          confirmed?: boolean
          cost: number
          created_at?: string
          created_by?: string | null
          deleted_at?: string | null
          disposed_amount?: number | null
          disposed_on?: string | null
          id?: string
          life_years?: number | null
          memo?: string | null
          method?: string
          name: string
          opening_accumulated?: number
          opening_on?: string | null
          rate?: number | null
          source_id?: string | null
          source_table?: string | null
          updated_at?: string
          updated_by_name?: string | null
        }
        Update: {
          acquired_on?: string
          branch?: string | null
          category?: string
          company_id?: string | null
          confirmed?: boolean
          cost?: number
          created_at?: string
          created_by?: string | null
          deleted_at?: string | null
          disposed_amount?: number | null
          disposed_on?: string | null
          id?: string
          life_years?: number | null
          memo?: string | null
          method?: string
          name?: string
          opening_accumulated?: number
          opening_on?: string | null
          rate?: number | null
          source_id?: string | null
          source_table?: string | null
          updated_at?: string
          updated_by_name?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "fixed_assets_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
        ]
      }
      flow_kinds: {
        Row: {
          is_active: boolean
          key: string
          sort: number
          title: string
        }
        ComputedFields: never
        Insert: {
          is_active?: boolean
          key: string
          sort?: number
          title: string
        }
        Update: {
          is_active?: boolean
          key?: string
          sort?: number
          title?: string
        }
        Relationships: []
      }
      flow_marks: {
        Row: {
          actor: string | null
          actor_name: string | null
          created_at: string
          done_on: string | null
          id: string
          mark: string
          note: string | null
          run_id: string
          seen: NonNullable<Json>
          seen_hash: string
          step_key: string
          undo_reason: string | null
          undone_at: string | null
          undone_by_name: string | null
        }
        ComputedFields: never
        Insert: {
          actor?: string | null
          actor_name?: string | null
          created_at?: string
          done_on?: string | null
          id?: string
          mark: string
          note?: string | null
          run_id: string
          seen?: NonNullable<Json>
          seen_hash: string
          step_key: string
          undo_reason?: string | null
          undone_at?: string | null
          undone_by_name?: string | null
        }
        Update: {
          actor?: string | null
          actor_name?: string | null
          created_at?: string
          done_on?: string | null
          id?: string
          mark?: string
          note?: string | null
          run_id?: string
          seen?: NonNullable<Json>
          seen_hash?: string
          step_key?: string
          undo_reason?: string | null
          undone_at?: string | null
          undone_by_name?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "flow_marks_run_id_fkey"
            columns: ["run_id"]
            isOneToOne: false
            referencedRelation: "flow_runs"
            referencedColumns: ["id"]
          },
        ]
      }
      flow_runs: {
        Row: {
          cancel_reason: string | null
          company_id: string | null
          due_on: string | null
          finished_at: string | null
          flow_key: string
          id: string
          started_at: string
          started_by: string | null
          started_by_name: string | null
          status: string
          subject_key: string
          title: string
        }
        ComputedFields: never
        Insert: {
          cancel_reason?: string | null
          company_id?: string | null
          due_on?: string | null
          finished_at?: string | null
          flow_key: string
          id?: string
          started_at?: string
          started_by?: string | null
          started_by_name?: string | null
          status?: string
          subject_key: string
          title: string
        }
        Update: {
          cancel_reason?: string | null
          company_id?: string | null
          due_on?: string | null
          finished_at?: string | null
          flow_key?: string
          id?: string
          started_at?: string
          started_by?: string | null
          started_by_name?: string | null
          status?: string
          subject_key?: string
          title?: string
        }
        Relationships: [
          {
            foreignKeyName: "flow_runs_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "flow_runs_flow_key_fkey"
            columns: ["flow_key"]
            isOneToOne: false
            referencedRelation: "flow_kinds"
            referencedColumns: ["key"]
          },
        ]
      }
      gl_accounts: {
        Row: {
          code: string
          created_at: string
          created_by_name: string | null
          grp: string | null
          is_active: boolean
          name: string
          updated_at: string
          updated_by_name: string | null
        }
        ComputedFields: never
        Insert: {
          code: string
          created_at?: string
          created_by_name?: string | null
          grp?: string | null
          is_active?: boolean
          name: string
          updated_at?: string
          updated_by_name?: string | null
        }
        Update: {
          code?: string
          created_at?: string
          created_by_name?: string | null
          grp?: string | null
          is_active?: boolean
          name?: string
          updated_at?: string
          updated_by_name?: string | null
        }
        Relationships: []
      }
      gl_book_log: {
        Row: {
          act: string
          actor: string | null
          actor_name: string | null
          at: string
          id: number
          now: Json | null
          ref: string
          was: Json | null
          what: string
        }
        ComputedFields: never
        Insert: {
          act: string
          actor?: string | null
          actor_name?: string | null
          at?: string
          id?: never
          now?: Json | null
          ref: string
          was?: Json | null
          what: string
        }
        Update: {
          act?: string
          actor?: string | null
          actor_name?: string | null
          at?: string
          id?: never
          now?: Json | null
          ref?: string
          was?: Json | null
          what?: string
        }
        Relationships: []
      }
      gl_manual: {
        Row: {
          branch: string | null
          client_key: string | null
          company_id: string
          created_at: string
          created_by: string | null
          created_by_name: string | null
          d: string
          decided_at: string | null
          decided_by: string | null
          decided_by_name: string | null
          id: string
          lines: NonNullable<Json>
          memo: string | null
          no: number
          reason: string | null
          rev: number
          status: string
          updated_at: string
          updated_by_name: string | null
          yr: number
          _gl_manual_json: Json | null
        }
        ComputedFields: "_gl_manual_json"
        Insert: {
          branch?: string | null
          client_key?: string | null
          company_id: string
          created_at?: string
          created_by?: string | null
          created_by_name?: string | null
          d: string
          decided_at?: string | null
          decided_by?: string | null
          decided_by_name?: string | null
          id?: string
          lines?: NonNullable<Json>
          memo?: string | null
          no: number
          reason?: string | null
          rev?: number
          status?: string
          updated_at?: string
          updated_by_name?: string | null
          yr: number
        }
        Update: {
          branch?: string | null
          client_key?: string | null
          company_id?: string
          created_at?: string
          created_by?: string | null
          created_by_name?: string | null
          d?: string
          decided_at?: string | null
          decided_by?: string | null
          decided_by_name?: string | null
          id?: string
          lines?: NonNullable<Json>
          memo?: string | null
          no?: number
          reason?: string | null
          rev?: number
          status?: string
          updated_at?: string
          updated_by_name?: string | null
          yr?: number
        }
        Relationships: [
          {
            foreignKeyName: "gl_manual_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
        ]
      }
      gl_openings: {
        Row: {
          as_of: string | null
          company_id: string
          lines: NonNullable<Json>
          rev: number
          saved_at: string | null
          saved_by: string | null
          saved_by_name: string | null
        }
        ComputedFields: never
        Insert: {
          as_of?: string | null
          company_id: string
          lines?: NonNullable<Json>
          rev?: number
          saved_at?: string | null
          saved_by?: string | null
          saved_by_name?: string | null
        }
        Update: {
          as_of?: string | null
          company_id?: string
          lines?: NonNullable<Json>
          rev?: number
          saved_at?: string | null
          saved_by?: string | null
          saved_by_name?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "gl_openings_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: true
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
        ]
      }
      gl_state: {
        Row: {
          frozen_through: string | null
          id: number
          ran_at: string | null
          ran_by_name: string | null
          result: Json | null
          took_ms: number | null
        }
        ComputedFields: never
        Insert: {
          frozen_through?: string | null
          id?: number
          ran_at?: string | null
          ran_by_name?: string | null
          result?: Json | null
          took_ms?: number | null
        }
        Update: {
          frozen_through?: string | null
          id?: number
          ran_at?: string | null
          ran_by_name?: string | null
          result?: Json | null
          took_ms?: number | null
        }
        Relationships: []
      }
      gl_vouchers: {
        Row: {
          bizno: string | null
          branch: string | null
          company_id: string | null
          created_at: string
          d: string
          detail: Json | null
          flags: string[]
          for_month: string | null
          frozen: boolean
          grp: string
          hash: string
          id: string
          key: string
          kind: string
          lines: NonNullable<Json>
          memo: string | null
          origin_id: string | null
          origin_type: string | null
          partner: string | null
          secret: boolean
          source: string
          updated_at: string
          vat: Json | null
        }
        ComputedFields: never
        Insert: {
          bizno?: string | null
          branch?: string | null
          company_id?: string | null
          created_at?: string
          d: string
          detail?: Json | null
          flags?: string[]
          for_month?: string | null
          frozen?: boolean
          grp: string
          hash: string
          id?: string
          key: string
          kind?: string
          lines: NonNullable<Json>
          memo?: string | null
          origin_id?: string | null
          origin_type?: string | null
          partner?: string | null
          secret?: boolean
          source: string
          updated_at?: string
          vat?: Json | null
        }
        Update: {
          bizno?: string | null
          branch?: string | null
          company_id?: string | null
          created_at?: string
          d?: string
          detail?: Json | null
          flags?: string[]
          for_month?: string | null
          frozen?: boolean
          grp?: string
          hash?: string
          id?: string
          key?: string
          kind?: string
          lines?: NonNullable<Json>
          memo?: string | null
          origin_id?: string | null
          origin_type?: string | null
          partner?: string | null
          secret?: boolean
          source?: string
          updated_at?: string
          vat?: Json | null
        }
        Relationships: [
          {
            foreignKeyName: "gl_vouchers_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
        ]
      }
      help_questions: {
        Row: {
          answer: string | null
          created_at: string
          helpful: boolean | null
          id: string
          problems: string[]
          question: string
          route: string | null
          screen: string | null
          user_id: string
          user_name: string | null
        }
        ComputedFields: never
        Insert: {
          answer?: string | null
          created_at?: string
          helpful?: boolean | null
          id?: string
          problems?: string[]
          question: string
          route?: string | null
          screen?: string | null
          user_id?: string
          user_name?: string | null
        }
        Update: {
          answer?: string | null
          created_at?: string
          helpful?: boolean | null
          id?: string
          problems?: string[]
          question?: string
          route?: string | null
          screen?: string | null
          user_id?: string
          user_name?: string | null
        }
        Relationships: []
      }
      hr_moves: {
        Row: {
          cancel_reason: string | null
          created_at: string
          created_by: string | null
          created_by_name: string | null
          employee_id: string
          id: string
          kind: string
          last_day: string | null
          on_date: string
          reason: string | null
          reason_kind: string | null
          status: string
        }
        ComputedFields: never
        Insert: {
          cancel_reason?: string | null
          created_at?: string
          created_by?: string | null
          created_by_name?: string | null
          employee_id: string
          id: string
          kind: string
          last_day?: string | null
          on_date: string
          reason?: string | null
          reason_kind?: string | null
          status?: string
        }
        Update: {
          cancel_reason?: string | null
          created_at?: string
          created_by?: string | null
          created_by_name?: string | null
          employee_id?: string
          id?: string
          kind?: string
          last_day?: string | null
          on_date?: string
          reason?: string | null
          reason_kind?: string | null
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "hr_moves_employee_id_fkey"
            columns: ["employee_id"]
            isOneToOne: false
            referencedRelation: "employees"
            referencedColumns: ["id"]
          },
        ]
      }
      hr_tasks: {
        Row: {
          basis: string
          checked: string
          done_at: string | null
          done_by_name: string | null
          done_on: string | null
          due_on: string | null
          hint: string
          id: string
          key: string
          move_id: string
          note: string | null
          required: boolean
          sort: number
          source_url: string | null
          status: string
          step: string
          title: string
          _hr_done: boolean | null
          _hr_task_json: Json | null
        }
        ComputedFields: "_hr_done" | "_hr_task_json"
        Insert: {
          basis?: string
          checked?: string
          done_at?: string | null
          done_by_name?: string | null
          done_on?: string | null
          due_on?: string | null
          hint?: string
          id?: string
          key: string
          move_id: string
          note?: string | null
          required?: boolean
          sort: number
          source_url?: string | null
          status?: string
          step: string
          title: string
        }
        Update: {
          basis?: string
          checked?: string
          done_at?: string | null
          done_by_name?: string | null
          done_on?: string | null
          due_on?: string | null
          hint?: string
          id?: string
          key?: string
          move_id?: string
          note?: string | null
          required?: boolean
          sort?: number
          source_url?: string | null
          status?: string
          step?: string
          title?: string
        }
        Relationships: [
          {
            foreignKeyName: "hr_tasks_move_id_fkey"
            columns: ["move_id"]
            isOneToOne: false
            referencedRelation: "hr_moves"
            referencedColumns: ["id"]
          },
        ]
      }
      insurance_companies: {
        Row: {
          address: string | null
          contact_person: string | null
          created_at: string
          email: string | null
          fax: string | null
          id: string
          is_active: boolean
          ledger_customer_id: string | null
          name: string
          notes: string | null
          phone: string | null
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          address?: string | null
          contact_person?: string | null
          created_at?: string
          email?: string | null
          fax?: string | null
          id?: string
          is_active?: boolean
          ledger_customer_id?: string | null
          name: string
          notes?: string | null
          phone?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          address?: string | null
          contact_person?: string | null
          created_at?: string
          email?: string | null
          fax?: string | null
          id?: string
          is_active?: boolean
          ledger_customer_id?: string | null
          name?: string
          notes?: string | null
          phone?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "insurance_companies_ledger_customer_id_fkey"
            columns: ["ledger_customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
        ]
      }
      insurance_estimate_items: {
        Row: {
          created_at: string
          diagram_id: string | null
          diagram_title: string | null
          id: string
          insurance_repair_id: string
          item_type: string
          notes: string | null
          part_code: string | null
          part_name: string
          quantity: number
          sort_order: number
          unit_price: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          diagram_id?: string | null
          diagram_title?: string | null
          id?: string
          insurance_repair_id: string
          item_type?: string
          notes?: string | null
          part_code?: string | null
          part_name?: string
          quantity?: number
          sort_order?: number
          unit_price?: number
          updated_at?: string
        }
        Update: {
          created_at?: string
          diagram_id?: string | null
          diagram_title?: string | null
          id?: string
          insurance_repair_id?: string
          item_type?: string
          notes?: string | null
          part_code?: string | null
          part_name?: string
          quantity?: number
          sort_order?: number
          unit_price?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "insurance_estimate_items_diagram_id_fkey"
            columns: ["diagram_id"]
            isOneToOne: false
            referencedRelation: "diagrams"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "insurance_estimate_items_insurance_repair_id_fkey"
            columns: ["insurance_repair_id"]
            isOneToOne: false
            referencedRelation: "insurance_repairs"
            referencedColumns: ["id"]
          },
        ]
      }
      insurance_repair_photos: {
        Row: {
          caption: string | null
          created_at: string
          file_name: string | null
          file_path: string
          id: string
          kind: string
          mime_type: string | null
          repair_id: string
          uploaded_by: string | null
        }
        ComputedFields: never
        Insert: {
          caption?: string | null
          created_at?: string
          file_name?: string | null
          file_path: string
          id?: string
          kind?: string
          mime_type?: string | null
          repair_id: string
          uploaded_by?: string | null
        }
        Update: {
          caption?: string | null
          created_at?: string
          file_name?: string | null
          file_path?: string
          id?: string
          kind?: string
          mime_type?: string | null
          repair_id?: string
          uploaded_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "insurance_repair_photos_repair_id_fkey"
            columns: ["repair_id"]
            isOneToOne: false
            referencedRelation: "insurance_repairs"
            referencedColumns: ["id"]
          },
        ]
      }
      insurance_repairs: {
        Row: {
          accident_date: string | null
          billed_at: string | null
          billed_by_name: string | null
          billed_customer: string | null
          billed_customer_amount: number | null
          billed_insurer: string | null
          billed_insurer_amount: number | null
          billed_on: string | null
          billed_parts: Json | null
          branch: string | null
          claim_amount: number | null
          claim_number: string | null
          claimed_at: string | null
          completed_at: string | null
          created_at: string
          customer_id: string | null
          deductible: number | null
          description: string | null
          estimate_amount: number | null
          id: string
          insurance_company_id: string | null
          machine_id: string | null
          no_ledger_reason: string | null
          notes: string | null
          paid_amount: number | null
          paid_at: string | null
          paid_elsewhere: boolean
          quote_id: string | null
          repair_done_at: string | null
          repair_started_at: string | null
          status: string
          technician: string | null
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          accident_date?: string | null
          billed_at?: string | null
          billed_by_name?: string | null
          billed_customer?: string | null
          billed_customer_amount?: number | null
          billed_insurer?: string | null
          billed_insurer_amount?: number | null
          billed_on?: string | null
          billed_parts?: Json | null
          branch?: string | null
          claim_amount?: number | null
          claim_number?: string | null
          claimed_at?: string | null
          completed_at?: string | null
          created_at?: string
          customer_id?: string | null
          deductible?: number | null
          description?: string | null
          estimate_amount?: number | null
          id?: string
          insurance_company_id?: string | null
          machine_id?: string | null
          no_ledger_reason?: string | null
          notes?: string | null
          paid_amount?: number | null
          paid_at?: string | null
          paid_elsewhere?: boolean
          quote_id?: string | null
          repair_done_at?: string | null
          repair_started_at?: string | null
          status?: string
          technician?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          accident_date?: string | null
          billed_at?: string | null
          billed_by_name?: string | null
          billed_customer?: string | null
          billed_customer_amount?: number | null
          billed_insurer?: string | null
          billed_insurer_amount?: number | null
          billed_on?: string | null
          billed_parts?: Json | null
          branch?: string | null
          claim_amount?: number | null
          claim_number?: string | null
          claimed_at?: string | null
          completed_at?: string | null
          created_at?: string
          customer_id?: string | null
          deductible?: number | null
          description?: string | null
          estimate_amount?: number | null
          id?: string
          insurance_company_id?: string | null
          machine_id?: string | null
          no_ledger_reason?: string | null
          notes?: string | null
          paid_amount?: number | null
          paid_at?: string | null
          paid_elsewhere?: boolean
          quote_id?: string | null
          repair_done_at?: string | null
          repair_started_at?: string | null
          status?: string
          technician?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "insurance_repairs_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "insurance_repairs_insurance_company_id_fkey"
            columns: ["insurance_company_id"]
            isOneToOne: false
            referencedRelation: "insurance_companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "insurance_repairs_machine_id_fkey"
            columns: ["machine_id"]
            isOneToOne: false
            referencedRelation: "machines"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "insurance_repairs_quote_id_fkey"
            columns: ["quote_id"]
            isOneToOne: false
            referencedRelation: "quotes"
            referencedColumns: ["id"]
          },
        ]
      }
      inventory: {
        Row: {
          alt_part_code: string | null
          branch: string
          created_at: string
          id: string
          location_main: string | null
          location_sub: string | null
          min_stock: number | null
          part_code: string
          part_name: string
          part_name_en: string | null
          price_basis: string | null
          purchase_price: number | null
          quantity: number | null
          sales_price: number | null
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          alt_part_code?: string | null
          branch?: string
          created_at?: string
          id?: string
          location_main?: string | null
          location_sub?: string | null
          min_stock?: number | null
          part_code: string
          part_name: string
          part_name_en?: string | null
          price_basis?: string | null
          purchase_price?: number | null
          quantity?: number | null
          sales_price?: number | null
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          alt_part_code?: string | null
          branch?: string
          created_at?: string
          id?: string
          location_main?: string | null
          location_sub?: string | null
          min_stock?: number | null
          part_code?: string
          part_name?: string
          part_name_en?: string | null
          price_basis?: string | null
          purchase_price?: number | null
          quantity?: number | null
          sales_price?: number | null
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: []
      }
      inventory_adjustments: {
        Row: {
          adjusted_by: string | null
          adjustment_qty: number
          branch: string
          created_at: string
          id: string
          new_qty: number
          part_code: string
          part_name: string
          previous_qty: number
          reason: string | null
        }
        ComputedFields: never
        Insert: {
          adjusted_by?: string | null
          adjustment_qty?: number
          branch?: string
          created_at?: string
          id?: string
          new_qty?: number
          part_code: string
          part_name: string
          previous_qty?: number
          reason?: string | null
        }
        Update: {
          adjusted_by?: string | null
          adjustment_qty?: number
          branch?: string
          created_at?: string
          id?: string
          new_qty?: number
          part_code?: string
          part_name?: string
          previous_qty?: number
          reason?: string | null
        }
        Relationships: []
      }
      inventory_location_photos: {
        Row: {
          branch: string
          created_at: string
          created_by: string | null
          id: string
          location: string | null
          note: string | null
          part_code: string
          photo_path: string
        }
        ComputedFields: never
        Insert: {
          branch: string
          created_at?: string
          created_by?: string | null
          id?: string
          location?: string | null
          note?: string | null
          part_code: string
          photo_path: string
        }
        Update: {
          branch?: string
          created_at?: string
          created_by?: string | null
          id?: string
          location?: string | null
          note?: string | null
          part_code?: string
          photo_path?: string
        }
        Relationships: []
      }
      inventory_moves: {
        Row: {
          actor: string | null
          actor_name: string | null
          adj_id: string | null
          at: string
          branch: string
          cost_basis: string | null
          id: number
          kind: string | null
          move_date: string
          op: string
          part_code: string
          part_name: string | null
          qty: number
          qty_after: number
          reason: string | null
          ref_cost: number | null
          ref_id: string | null
          ref_type: string | null
          tx: number
        }
        ComputedFields: never
        Insert: {
          actor?: string | null
          actor_name?: string | null
          adj_id?: string | null
          at?: string
          branch: string
          cost_basis?: string | null
          id?: number
          kind?: string | null
          move_date?: string
          op: string
          part_code: string
          part_name?: string | null
          qty: number
          qty_after: number
          reason?: string | null
          ref_cost?: number | null
          ref_id?: string | null
          ref_type?: string | null
          tx?: number
        }
        Update: {
          actor?: string | null
          actor_name?: string | null
          adj_id?: string | null
          at?: string
          branch?: string
          cost_basis?: string | null
          id?: number
          kind?: string | null
          move_date?: string
          op?: string
          part_code?: string
          part_name?: string | null
          qty?: number
          qty_after?: number
          reason?: string | null
          ref_cost?: number | null
          ref_id?: string | null
          ref_type?: string | null
          tx?: number
        }
        Relationships: []
      }
      knowledge_chunks: {
        Row: {
          chunk_index: number
          content: string
          created_at: string
          document_id: string
          embedding: string | null
          id: string
          page_end: number | null
          page_start: number | null
          segment_index: number | null
        }
        ComputedFields: never
        Insert: {
          chunk_index: number
          content: string
          created_at?: string
          document_id: string
          embedding?: string | null
          id?: string
          page_end?: number | null
          page_start?: number | null
          segment_index?: number | null
        }
        Update: {
          chunk_index?: number
          content?: string
          created_at?: string
          document_id?: string
          embedding?: string | null
          id?: string
          page_end?: number | null
          page_start?: number | null
          segment_index?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "knowledge_chunks_document_id_fkey"
            columns: ["document_id"]
            isOneToOne: false
            referencedRelation: "knowledge_documents"
            referencedColumns: ["id"]
          },
        ]
      }
      knowledge_documents: {
        Row: {
          chunk_count: number | null
          cover_path: string | null
          created_at: string
          error_message: string | null
          file_path: string
          file_size: number | null
          format: string
          id: string
          made_from: string[] | null
          mime_type: string | null
          page_count: number | null
          processed_segments: number | null
          source_name: string | null
          status: string
          title: string
          toc: Json | null
          total_segments: number | null
          updated_at: string
          uploaded_by: string | null
        }
        ComputedFields: never
        Insert: {
          chunk_count?: number | null
          cover_path?: string | null
          created_at?: string
          error_message?: string | null
          file_path: string
          file_size?: number | null
          format?: string
          id?: string
          made_from?: string[] | null
          mime_type?: string | null
          page_count?: number | null
          processed_segments?: number | null
          source_name?: string | null
          status?: string
          title: string
          toc?: Json | null
          total_segments?: number | null
          updated_at?: string
          uploaded_by?: string | null
        }
        Update: {
          chunk_count?: number | null
          cover_path?: string | null
          created_at?: string
          error_message?: string | null
          file_path?: string
          file_size?: number | null
          format?: string
          id?: string
          made_from?: string[] | null
          mime_type?: string | null
          page_count?: number | null
          processed_segments?: number | null
          source_name?: string | null
          status?: string
          title?: string
          toc?: Json | null
          total_segments?: number | null
          updated_at?: string
          uploaded_by?: string | null
        }
        Relationships: []
      }
      knowledge_pages: {
        Row: {
          claimed_at: string | null
          clean_path: string | null
          content: string
          content_from: string
          created_at: string
          document_id: string
          height: number
          id: string
          image_path: string
          indexed_at: string | null
          page_no: number
          read_error: string | null
          read_state: string
          search_text: string | null
          thumb_path: string | null
          updated_at: string
          width: number
        }
        ComputedFields: never
        Insert: {
          claimed_at?: string | null
          clean_path?: string | null
          content?: string
          content_from?: string
          created_at?: string
          document_id: string
          height: number
          id?: string
          image_path: string
          indexed_at?: string | null
          page_no: number
          read_error?: string | null
          read_state?: string
          search_text?: never
          thumb_path?: string | null
          updated_at?: string
          width: number
        }
        Update: {
          claimed_at?: string | null
          clean_path?: string | null
          content?: string
          content_from?: string
          created_at?: string
          document_id?: string
          height?: number
          id?: string
          image_path?: string
          indexed_at?: string | null
          page_no?: number
          read_error?: string | null
          read_state?: string
          search_text?: never
          thumb_path?: string | null
          updated_at?: string
          width?: number
        }
        Relationships: [
          {
            foreignKeyName: "knowledge_pages_document_id_fkey"
            columns: ["document_id"]
            isOneToOne: false
            referencedRelation: "knowledge_documents"
            referencedColumns: ["id"]
          },
        ]
      }
      leave_adjustments: {
        Row: {
          created_at: string
          created_by: string | null
          days: number
          employee_id: string
          id: string
          period_start: string
          reason: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          days: number
          employee_id: string
          id?: string
          period_start: string
          reason: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          days?: number
          employee_id?: string
          id?: string
          period_start?: string
          reason?: string
        }
        Relationships: [
          {
            foreignKeyName: "leave_adjustments_employee_id_fkey"
            columns: ["employee_id"]
            isOneToOne: false
            referencedRelation: "employees"
            referencedColumns: ["id"]
          },
        ]
      }
      leave_requests: {
        Row: {
          created_at: string
          days: number
          decided_at: string | null
          decided_by: string | null
          decision_note: string | null
          employee_id: string
          end_date: string
          id: string
          kind: string
          reason: string | null
          requested_by: string | null
          start_date: string
          status: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          days: number
          decided_at?: string | null
          decided_by?: string | null
          decision_note?: string | null
          employee_id: string
          end_date: string
          id?: string
          kind: string
          reason?: string | null
          requested_by?: string | null
          start_date: string
          status?: string
        }
        Update: {
          created_at?: string
          days?: number
          decided_at?: string | null
          decided_by?: string | null
          decision_note?: string | null
          employee_id?: string
          end_date?: string
          id?: string
          kind?: string
          reason?: string | null
          requested_by?: string | null
          start_date?: string
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "leave_requests_employee_id_fkey"
            columns: ["employee_id"]
            isOneToOne: false
            referencedRelation: "employees"
            referencedColumns: ["id"]
          },
        ]
      }
      ledger_close_hold: {
        Row: {
          discount_amount: number | null
          entry_date: string | null
          id: number
          item_code: string | null
          kind: string | null
          origin_id: string | null
          origin_type: string | null
          paid_amount: number | null
          quantity: number | null
          source_key: string | null
          supply_amount: number | null
          tax_type: string | null
          total_amount: number | null
          tx: number
          unit_price: number | null
          vat_amount: number | null
        }
        ComputedFields: never
        Insert: {
          discount_amount?: number | null
          entry_date?: string | null
          id?: number
          item_code?: string | null
          kind?: string | null
          origin_id?: string | null
          origin_type?: string | null
          paid_amount?: number | null
          quantity?: number | null
          source_key?: string | null
          supply_amount?: number | null
          tax_type?: string | null
          total_amount?: number | null
          tx?: number
          unit_price?: number | null
          vat_amount?: number | null
        }
        Update: {
          discount_amount?: number | null
          entry_date?: string | null
          id?: number
          item_code?: string | null
          kind?: string | null
          origin_id?: string | null
          origin_type?: string | null
          paid_amount?: number | null
          quantity?: number | null
          source_key?: string | null
          supply_amount?: number | null
          tax_type?: string | null
          total_amount?: number | null
          tx?: number
          unit_price?: number | null
          vat_amount?: number | null
        }
        Relationships: []
      }
      ledger_deletes: {
        Row: {
          action: string
          amount: number
          customer_id: string | null
          data: NonNullable<Json>
          deleted_at: string
          deleted_by: string | null
          deleted_by_name: string | null
          first_date: string | null
          id: string
          items: NonNullable<Json>
          last_date: string | null
          line_count: number
          machine_ids: string[]
          note: string | null
          tx: number | null
          undone_at: string | null
          undone_by: string | null
          undone_by_name: string | null
        }
        ComputedFields: never
        Insert: {
          action?: string
          amount?: number
          customer_id?: string | null
          data?: NonNullable<Json>
          deleted_at?: string
          deleted_by?: string | null
          deleted_by_name?: string | null
          first_date?: string | null
          id?: string
          items?: NonNullable<Json>
          last_date?: string | null
          line_count?: number
          machine_ids?: string[]
          note?: string | null
          tx?: number | null
          undone_at?: string | null
          undone_by?: string | null
          undone_by_name?: string | null
        }
        Update: {
          action?: string
          amount?: number
          customer_id?: string | null
          data?: NonNullable<Json>
          deleted_at?: string
          deleted_by?: string | null
          deleted_by_name?: string | null
          first_date?: string | null
          id?: string
          items?: NonNullable<Json>
          last_date?: string | null
          line_count?: number
          machine_ids?: string[]
          note?: string | null
          tx?: number | null
          undone_at?: string | null
          undone_by?: string | null
          undone_by_name?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "ledger_deletes_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
        ]
      }
      ledger_entries: {
        Row: {
          book: string
          created_at: string
          customer_id: string
          discount_amount: number
          entry_date: string
          for_customer_id: string | null
          id: string
          imported_by: string | null
          is_free: boolean
          item_code: string | null
          item_name: string
          kind: string
          legacy_customer_code: string | null
          origin_id: string | null
          origin_type: string | null
          paid_amount: number
          quantity: number | null
          recorded_at: string | null
          source: string
          source_key: string
          spec: string | null
          staff: string | null
          stock_branch: string | null
          supply_amount: number
          tax_type: string | null
          total_amount: number
          unit: string | null
          unit_price: number
          vat_amount: number
          _ledger_line_snap: Json | null
        }
        ComputedFields: "_ledger_line_snap"
        Insert: {
          book?: string
          created_at?: string
          customer_id: string
          discount_amount?: number
          entry_date: string
          for_customer_id?: string | null
          id?: string
          imported_by?: string | null
          is_free?: boolean
          item_code?: string | null
          item_name?: string
          kind: string
          legacy_customer_code?: string | null
          origin_id?: string | null
          origin_type?: string | null
          paid_amount?: number
          quantity?: number | null
          recorded_at?: string | null
          source?: string
          source_key: string
          spec?: string | null
          staff?: string | null
          stock_branch?: string | null
          supply_amount?: number
          tax_type?: string | null
          total_amount?: number
          unit?: string | null
          unit_price?: number
          vat_amount?: number
        }
        Update: {
          book?: string
          created_at?: string
          customer_id?: string
          discount_amount?: number
          entry_date?: string
          for_customer_id?: string | null
          id?: string
          imported_by?: string | null
          is_free?: boolean
          item_code?: string | null
          item_name?: string
          kind?: string
          legacy_customer_code?: string | null
          origin_id?: string | null
          origin_type?: string | null
          paid_amount?: number
          quantity?: number | null
          recorded_at?: string | null
          source?: string
          source_key?: string
          spec?: string | null
          staff?: string | null
          stock_branch?: string | null
          supply_amount?: number
          tax_type?: string | null
          total_amount?: number
          unit?: string | null
          unit_price?: number
          vat_amount?: number
        }
        Relationships: [
          {
            foreignKeyName: "ledger_entries_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
        ]
      }
      ledger_line_fixes: {
        Row: {
          after: Json | null
          after_amount: number | null
          amount: number
          before: Json | null
          before_amount: number | null
          code: string | null
          customer_id: string | null
          entry_date: string | null
          fix_id: string
          id: number
          kind: string
          new_amount: number | null
          new_date: string | null
          source_key: string
        }
        ComputedFields: never
        Insert: {
          after?: Json | null
          after_amount?: number | null
          amount?: number
          before?: Json | null
          before_amount?: number | null
          code?: string | null
          customer_id?: string | null
          entry_date?: string | null
          fix_id: string
          id?: never
          kind: string
          new_amount?: number | null
          new_date?: string | null
          source_key: string
        }
        Update: {
          after?: Json | null
          after_amount?: number | null
          amount?: number
          before?: Json | null
          before_amount?: number | null
          code?: string | null
          customer_id?: string | null
          entry_date?: string | null
          fix_id?: string
          id?: never
          kind?: string
          new_amount?: number | null
          new_date?: string | null
          source_key?: string
        }
        Relationships: [
          {
            foreignKeyName: "ledger_line_fixes_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ledger_line_fixes_fix_id_fkey"
            columns: ["fix_id"]
            isOneToOne: false
            referencedRelation: "ledger_deletes"
            referencedColumns: ["id"]
          },
        ]
      }
      ledger_move_lines: {
        Row: {
          after_amount: number | null
          amount: number
          before_amount: number | null
          entry_date: string | null
          id: number
          kind: string
          label: string | null
          move_id: string
          new_code: string | null
          origin_id: string | null
          prev_code: string | null
          prev_customer_id: string | null
          prev_ref: string | null
          source_key: string | null
        }
        ComputedFields: never
        Insert: {
          after_amount?: number | null
          amount?: number
          before_amount?: number | null
          entry_date?: string | null
          id?: never
          kind: string
          label?: string | null
          move_id: string
          new_code?: string | null
          origin_id?: string | null
          prev_code?: string | null
          prev_customer_id?: string | null
          prev_ref?: string | null
          source_key?: string | null
        }
        Update: {
          after_amount?: number | null
          amount?: number
          before_amount?: number | null
          entry_date?: string | null
          id?: never
          kind?: string
          label?: string | null
          move_id?: string
          new_code?: string | null
          origin_id?: string | null
          prev_code?: string | null
          prev_customer_id?: string | null
          prev_ref?: string | null
          source_key?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "ledger_move_lines_move_id_fkey"
            columns: ["move_id"]
            isOneToOne: false
            referencedRelation: "ledger_moves"
            referencedColumns: ["id"]
          },
        ]
      }
      ledger_moves: {
        Row: {
          amount: number
          first_date: string | null
          from_customer: string | null
          id: string
          keep_tag: boolean
          last_date: string | null
          line_count: number
          moved_at: string
          moved_by: string | null
          moved_by_name: string | null
          note: string | null
          to_customer: string | null
          undone_at: string | null
          undone_by: string | null
          undone_by_name: string | null
        }
        ComputedFields: never
        Insert: {
          amount?: number
          first_date?: string | null
          from_customer?: string | null
          id?: string
          keep_tag?: boolean
          last_date?: string | null
          line_count?: number
          moved_at?: string
          moved_by?: string | null
          moved_by_name?: string | null
          note?: string | null
          to_customer?: string | null
          undone_at?: string | null
          undone_by?: string | null
          undone_by_name?: string | null
        }
        Update: {
          amount?: number
          first_date?: string | null
          from_customer?: string | null
          id?: string
          keep_tag?: boolean
          last_date?: string | null
          line_count?: number
          moved_at?: string
          moved_by?: string | null
          moved_by_name?: string | null
          note?: string | null
          to_customer?: string | null
          undone_at?: string | null
          undone_by?: string | null
          undone_by_name?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "ledger_moves_from_customer_fkey"
            columns: ["from_customer"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ledger_moves_to_customer_fkey"
            columns: ["to_customer"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
        ]
      }
      ledger_overlap_dismissals: {
        Row: {
          amount: number | null
          dismissed_at: string
          dismissed_by: string | null
          mj_date: string | null
          origin_id: string
          origin_type: string
        }
        ComputedFields: never
        Insert: {
          amount?: number | null
          dismissed_at?: string
          dismissed_by?: string | null
          mj_date?: string | null
          origin_id: string
          origin_type: string
        }
        Update: {
          amount?: number | null
          dismissed_at?: string
          dismissed_by?: string | null
          mj_date?: string | null
          origin_id?: string
          origin_type?: string
        }
        Relationships: []
      }
      ledger_settings: {
        Row: {
          activated_at: string
          closed_at: string | null
          closed_by: string | null
          closed_through: string | null
          id: number
          switch_date: string
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          activated_at?: string
          closed_at?: string | null
          closed_by?: string | null
          closed_through?: string | null
          id?: number
          switch_date?: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          activated_at?: string
          closed_at?: string | null
          closed_by?: string | null
          closed_through?: string | null
          id?: number
          switch_date?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: []
      }
      loan_alerts: {
        Row: {
          created_at: string
          delivered: number | null
          devices: number | null
          due: string
          error: string | null
          kind: string
          loan_id: string
          recipients: number
          stage: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          delivered?: number | null
          devices?: number | null
          due: string
          error?: string | null
          kind: string
          loan_id: string
          recipients?: number
          stage: string
        }
        Update: {
          created_at?: string
          delivered?: number | null
          devices?: number | null
          due?: string
          error?: string | null
          kind?: string
          loan_id?: string
          recipients?: number
          stage?: string
        }
        Relationships: [
          {
            foreignKeyName: "loan_alerts_loan_id_fkey"
            columns: ["loan_id"]
            isOneToOne: false
            referencedRelation: "loans"
            referencedColumns: ["id"]
          },
        ]
      }
      loan_events: {
        Row: {
          amount: number | null
          applied_rate: number | null
          bank_transaction_id: string | null
          base_rate: number | null
          created_at: string
          created_by: string | null
          created_by_name: string | null
          event_date: string
          id: string
          kind: string
          loan_id: string
          memo: string | null
          new_maturity: string | null
          spread: number | null
        }
        ComputedFields: never
        Insert: {
          amount?: number | null
          applied_rate?: number | null
          bank_transaction_id?: string | null
          base_rate?: number | null
          created_at?: string
          created_by?: string | null
          created_by_name?: string | null
          event_date: string
          id?: string
          kind: string
          loan_id: string
          memo?: string | null
          new_maturity?: string | null
          spread?: number | null
        }
        Update: {
          amount?: number | null
          applied_rate?: number | null
          bank_transaction_id?: string | null
          base_rate?: number | null
          created_at?: string
          created_by?: string | null
          created_by_name?: string | null
          event_date?: string
          id?: string
          kind?: string
          loan_id?: string
          memo?: string | null
          new_maturity?: string | null
          spread?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "loan_events_bank_transaction_id_fkey"
            columns: ["bank_transaction_id"]
            isOneToOne: false
            referencedRelation: "bank_transactions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "loan_events_loan_id_fkey"
            columns: ["loan_id"]
            isOneToOne: false
            referencedRelation: "loans"
            referencedColumns: ["id"]
          },
        ]
      }
      loans: {
        Row: {
          account_tail: string | null
          balance: number
          collateral: string | null
          company_id: string
          created_at: string
          created_by: string | null
          first_maturity: string
          id: string
          interest_alert: boolean
          interest_cycle_months: number
          interest_day: number | null
          lender: string
          lender_office: string | null
          loan_kind: string
          maturity_date: string
          memo: string | null
          nickname: string | null
          notify: string | null
          office_phone: string | null
          pay_account_id: string | null
          principal: number
          rate_kind: string | null
          rate_reset_months: number | null
          repaid_on: string | null
          repayment_type: string
          start_date: string
          status: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          account_tail?: string | null
          balance?: number
          collateral?: string | null
          company_id: string
          created_at?: string
          created_by?: string | null
          first_maturity: string
          id?: string
          interest_alert?: boolean
          interest_cycle_months?: number
          interest_day?: number | null
          lender: string
          lender_office?: string | null
          loan_kind: string
          maturity_date: string
          memo?: string | null
          nickname?: string | null
          notify?: string | null
          office_phone?: string | null
          pay_account_id?: string | null
          principal: number
          rate_kind?: string | null
          rate_reset_months?: number | null
          repaid_on?: string | null
          repayment_type?: string
          start_date: string
          status?: string
          updated_at?: string
        }
        Update: {
          account_tail?: string | null
          balance?: number
          collateral?: string | null
          company_id?: string
          created_at?: string
          created_by?: string | null
          first_maturity?: string
          id?: string
          interest_alert?: boolean
          interest_cycle_months?: number
          interest_day?: number | null
          lender?: string
          lender_office?: string | null
          loan_kind?: string
          maturity_date?: string
          memo?: string | null
          nickname?: string | null
          notify?: string | null
          office_phone?: string | null
          pay_account_id?: string | null
          principal?: number
          rate_kind?: string | null
          rate_reset_months?: number | null
          repaid_on?: string | null
          repayment_type?: string
          start_date?: string
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "loans_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "loans_pay_account_id_fkey"
            columns: ["pay_account_id"]
            isOneToOne: false
            referencedRelation: "bank_accounts"
            referencedColumns: ["id"]
          },
        ]
      }
      machine_50h_services: {
        Row: {
          created_at: string
          done_on: string | null
          hours: number | null
          id: string
          machine_id: string
          notes: string | null
          onsite_visit_id: string | null
          skip_reason: string | null
          skipped: boolean
          technician: string | null
          updated_at: string
          updated_by: string | null
          ycms_done: boolean
          ycms_done_on: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          done_on?: string | null
          hours?: number | null
          id?: string
          machine_id: string
          notes?: string | null
          onsite_visit_id?: string | null
          skip_reason?: string | null
          skipped?: boolean
          technician?: string | null
          updated_at?: string
          updated_by?: string | null
          ycms_done?: boolean
          ycms_done_on?: string | null
        }
        Update: {
          created_at?: string
          done_on?: string | null
          hours?: number | null
          id?: string
          machine_id?: string
          notes?: string | null
          onsite_visit_id?: string | null
          skip_reason?: string | null
          skipped?: boolean
          technician?: string | null
          updated_at?: string
          updated_by?: string | null
          ycms_done?: boolean
          ycms_done_on?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "machine_50h_services_machine_id_fkey"
            columns: ["machine_id"]
            isOneToOne: true
            referencedRelation: "machines"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "machine_50h_services_onsite_visit_id_fkey"
            columns: ["onsite_visit_id"]
            isOneToOne: false
            referencedRelation: "onsite_visits"
            referencedColumns: ["id"]
          },
        ]
      }
      machine_attachments: {
        Row: {
          brand: string | null
          catalog_id: string | null
          created_at: string | null
          from_stock: Json | null
          id: string
          machine_id: string
          model: string | null
          name: string
          notes: string | null
          rotary_blade: string | null
          serial_number: string | null
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          brand?: string | null
          catalog_id?: string | null
          created_at?: string | null
          from_stock?: Json | null
          id?: string
          machine_id: string
          model?: string | null
          name: string
          notes?: string | null
          rotary_blade?: string | null
          serial_number?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          brand?: string | null
          catalog_id?: string | null
          created_at?: string | null
          from_stock?: Json | null
          id?: string
          machine_id?: string
          model?: string | null
          name?: string
          notes?: string | null
          rotary_blade?: string | null
          serial_number?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "machine_attachments_catalog_id_fkey"
            columns: ["catalog_id"]
            isOneToOne: false
            referencedRelation: "attachment_catalog"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "machine_attachments_machine_id_fkey"
            columns: ["machine_id"]
            isOneToOne: false
            referencedRelation: "machines"
            referencedColumns: ["id"]
          },
        ]
      }
      machine_filing_rules: {
        Row: {
          checked_on: string | null
          days: number
          kind: string
          law: string
          source_url: string | null
          updated_at: string
          updated_by_name: string | null
          who: string
        }
        ComputedFields: never
        Insert: {
          checked_on?: string | null
          days: number
          kind: string
          law: string
          source_url?: string | null
          updated_at?: string
          updated_by_name?: string | null
          who?: string
        }
        Update: {
          checked_on?: string | null
          days?: number
          kind?: string
          law?: string
          source_url?: string | null
          updated_at?: string
          updated_by_name?: string | null
          who?: string
        }
        Relationships: []
      }
      machine_filings: {
        Row: {
          created_at: string
          done_at: string | null
          done_by: string | null
          done_by_name: string | null
          due_on: string
          event_on: string
          filed_on: string | null
          history_id: string | null
          id: string
          kind: string
          machine_id: string
          reason: string | null
          receipt_no: string | null
          status: string
          updated_at: string
          _filing_json: Json | null
        }
        ComputedFields: "_filing_json"
        Insert: {
          created_at?: string
          done_at?: string | null
          done_by?: string | null
          done_by_name?: string | null
          due_on: string
          event_on: string
          filed_on?: string | null
          history_id?: string | null
          id?: string
          kind: string
          machine_id: string
          reason?: string | null
          receipt_no?: string | null
          status?: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          done_at?: string | null
          done_by?: string | null
          done_by_name?: string | null
          due_on?: string
          event_on?: string
          filed_on?: string | null
          history_id?: string | null
          id?: string
          kind?: string
          machine_id?: string
          reason?: string | null
          receipt_no?: string | null
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "machine_filings_kind_fkey"
            columns: ["kind"]
            isOneToOne: false
            referencedRelation: "machine_filing_rules"
            referencedColumns: ["kind"]
          },
          {
            foreignKeyName: "machine_filings_machine_id_fkey"
            columns: ["machine_id"]
            isOneToOne: false
            referencedRelation: "machines"
            referencedColumns: ["id"]
          },
        ]
      }
      machine_merge_log: {
        Row: {
          created_at: string
          dropped: NonNullable<Json>
          dst_before: NonNullable<Json>
          dst_id: string
          id: string
          merged_by: string | null
          merged_by_name: string | null
          moved: NonNullable<Json>
          src_id: string
          src_row: NonNullable<Json>
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          dropped?: NonNullable<Json>
          dst_before: NonNullable<Json>
          dst_id: string
          id?: string
          merged_by?: string | null
          merged_by_name?: string | null
          moved?: NonNullable<Json>
          src_id: string
          src_row: NonNullable<Json>
        }
        Update: {
          created_at?: string
          dropped?: NonNullable<Json>
          dst_before?: NonNullable<Json>
          dst_id?: string
          id?: string
          merged_by?: string | null
          merged_by_name?: string | null
          moved?: NonNullable<Json>
          src_id?: string
          src_row?: NonNullable<Json>
        }
        Relationships: []
      }
      machine_photos: {
        Row: {
          bucket: string
          compressed_size: number | null
          created_at: string
          file_name: string
          file_path: string
          id: string
          machine_id: string
          mime_type: string
          original_size: number | null
          purchase_id: string | null
          updated_at: string
          uploaded_by: string | null
        }
        ComputedFields: never
        Insert: {
          bucket?: string
          compressed_size?: number | null
          created_at?: string
          file_name: string
          file_path: string
          id?: string
          machine_id: string
          mime_type?: string
          original_size?: number | null
          purchase_id?: string | null
          updated_at?: string
          uploaded_by?: string | null
        }
        Update: {
          bucket?: string
          compressed_size?: number | null
          created_at?: string
          file_name?: string
          file_path?: string
          id?: string
          machine_id?: string
          mime_type?: string
          original_size?: number | null
          purchase_id?: string | null
          updated_at?: string
          uploaded_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "machine_photos_machine_id_fkey"
            columns: ["machine_id"]
            isOneToOne: false
            referencedRelation: "machines"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "machine_photos_purchase_id_fkey"
            columns: ["purchase_id"]
            isOneToOne: false
            referencedRelation: "purchases"
            referencedColumns: ["id"]
          },
        ]
      }
      machine_price_book: {
        Row: {
          brand: string
          cost_basis: string | null
          cost_price: number | null
          created_at: string
          edition: string | null
          effective_on: string | null
          id: string
          list_price: number | null
          model: string
          price_note: string | null
          product_id: string | null
          sort_order: number
          source: string | null
          stock_qty: number | null
          supply_price: number | null
          updated_at: string
          variant: string | null
          vat_excluded: boolean | null
        }
        ComputedFields: never
        Insert: {
          brand: string
          cost_basis?: string | null
          cost_price?: number | null
          created_at?: string
          edition?: string | null
          effective_on?: string | null
          id?: string
          list_price?: number | null
          model: string
          price_note?: string | null
          product_id?: string | null
          sort_order?: number
          source?: string | null
          stock_qty?: number | null
          supply_price?: number | null
          updated_at?: string
          variant?: string | null
          vat_excluded?: boolean | null
        }
        Update: {
          brand?: string
          cost_basis?: string | null
          cost_price?: number | null
          created_at?: string
          edition?: string | null
          effective_on?: string | null
          id?: string
          list_price?: number | null
          model?: string
          price_note?: string | null
          product_id?: string | null
          sort_order?: number
          source?: string | null
          stock_qty?: number | null
          supply_price?: number | null
          updated_at?: string
          variant?: string | null
          vat_excluded?: boolean | null
        }
        Relationships: [
          {
            foreignKeyName: "machine_price_book_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "quote_products"
            referencedColumns: ["id"]
          },
        ]
      }
      machine_sale_closings: {
        Row: {
          created_at: string
          delivered_on: string | null
          flaws: string | null
          flaws_at: string | null
          flaws_by_name: string | null
          flaws_none: boolean
          handover_at: string | null
          handover_by_name: string | null
          id: string
          items: string | null
          paper_place: string | null
          place: string | null
          receiver_name: string | null
          receiver_rel: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          delivered_on?: string | null
          flaws?: string | null
          flaws_at?: string | null
          flaws_by_name?: string | null
          flaws_none?: boolean
          handover_at?: string | null
          handover_by_name?: string | null
          id: string
          items?: string | null
          paper_place?: string | null
          place?: string | null
          receiver_name?: string | null
          receiver_rel?: string | null
          updated_at?: string
        }
        Update: {
          created_at?: string
          delivered_on?: string | null
          flaws?: string | null
          flaws_at?: string | null
          flaws_by_name?: string | null
          flaws_none?: boolean
          handover_at?: string | null
          handover_by_name?: string | null
          id?: string
          items?: string | null
          paper_place?: string | null
          place?: string | null
          receiver_name?: string | null
          receiver_rel?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      machine_sale_costs: {
        Row: {
          created_at: string
          history_id: string | null
          id: string
          labor_cost: number
          machine_id: string
          memo: string | null
          other_cost: number
          parts_cost: number
          purchase_cost: number | null
          transport_cost: number
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          history_id?: string | null
          id?: string
          labor_cost?: number
          machine_id: string
          memo?: string | null
          other_cost?: number
          parts_cost?: number
          purchase_cost?: number | null
          transport_cost?: number
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          created_at?: string
          history_id?: string | null
          id?: string
          labor_cost?: number
          machine_id?: string
          memo?: string | null
          other_cost?: number
          parts_cost?: number
          purchase_cost?: number | null
          transport_cost?: number
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "machine_sale_costs_history_id_fkey"
            columns: ["history_id"]
            isOneToOne: true
            referencedRelation: "machine_sales_history"
            referencedColumns: ["id"]
          },
        ]
      }
      machine_sales_history: {
        Row: {
          created_at: string
          deduction: number | null
          event_date: string
          event_type: string
          from_customer_id: string | null
          id: string
          machine_id: string
          mileage: number | null
          notes: string | null
          onspot_method: string | null
          onspot_paid: number | null
          prev_state: Json | null
          price: number | null
          refund_method: string | null
          related_machine_id: string | null
          sale_history_id: string | null
          to_customer_id: string | null
          updated_at: string
          updated_by: string | null
          walkin_branch: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          deduction?: number | null
          event_date: string
          event_type: string
          from_customer_id?: string | null
          id?: string
          machine_id: string
          mileage?: number | null
          notes?: string | null
          onspot_method?: string | null
          onspot_paid?: number | null
          prev_state?: Json | null
          price?: number | null
          refund_method?: string | null
          related_machine_id?: string | null
          sale_history_id?: string | null
          to_customer_id?: string | null
          updated_at?: string
          updated_by?: string | null
          walkin_branch?: string | null
        }
        Update: {
          created_at?: string
          deduction?: number | null
          event_date?: string
          event_type?: string
          from_customer_id?: string | null
          id?: string
          machine_id?: string
          mileage?: number | null
          notes?: string | null
          onspot_method?: string | null
          onspot_paid?: number | null
          prev_state?: Json | null
          price?: number | null
          refund_method?: string | null
          related_machine_id?: string | null
          sale_history_id?: string | null
          to_customer_id?: string | null
          updated_at?: string
          updated_by?: string | null
          walkin_branch?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "machine_sales_history_from_customer_id_fkey"
            columns: ["from_customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "machine_sales_history_machine_id_fkey"
            columns: ["machine_id"]
            isOneToOne: false
            referencedRelation: "machines"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "machine_sales_history_to_customer_id_fkey"
            columns: ["to_customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
        ]
      }
      machines: {
        Row: {
          built_on: string | null
          catalog_id: string | null
          classification: string | null
          created_at: string
          customer_id: string | null
          ecu_hp: number | null
          ecu_mapped: boolean | null
          engine_number: string | null
          entry_date: string
          id: string
          key_number: string | null
          kind: string
          machine_type: string
          manufacturer: string | null
          model_name: string
          mounted_on: string | null
          notes: string | null
          price_basis: string | null
          purchase_price: number | null
          sale_date: string | null
          sale_price: number | null
          salesperson: string | null
          search_vec: unknown
          serial_number: string
          status: string
          storage_location: string | null
          updated_at: string
          updated_by: string | null
          _machine_brief: Json | null
        }
        ComputedFields: "_machine_brief"
        Insert: {
          built_on?: string | null
          catalog_id?: string | null
          classification?: string | null
          created_at?: string
          customer_id?: string | null
          ecu_hp?: number | null
          ecu_mapped?: boolean | null
          engine_number?: string | null
          entry_date: string
          id?: string
          key_number?: string | null
          kind: string
          machine_type: string
          manufacturer?: string | null
          model_name: string
          mounted_on?: string | null
          notes?: string | null
          price_basis?: string | null
          purchase_price?: number | null
          sale_date?: string | null
          sale_price?: number | null
          salesperson?: string | null
          search_vec?: unknown
          serial_number: string
          status?: string
          storage_location?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          built_on?: string | null
          catalog_id?: string | null
          classification?: string | null
          created_at?: string
          customer_id?: string | null
          ecu_hp?: number | null
          ecu_mapped?: boolean | null
          engine_number?: string | null
          entry_date?: string
          id?: string
          key_number?: string | null
          kind?: string
          machine_type?: string
          manufacturer?: string | null
          model_name?: string
          mounted_on?: string | null
          notes?: string | null
          price_basis?: string | null
          purchase_price?: number | null
          sale_date?: string | null
          sale_price?: number | null
          salesperson?: string | null
          search_vec?: unknown
          serial_number?: string
          status?: string
          storage_location?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "machines_catalog_id_fkey"
            columns: ["catalog_id"]
            isOneToOne: false
            referencedRelation: "attachment_catalog"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "machines_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "machines_mounted_on_fkey"
            columns: ["mounted_on"]
            isOneToOne: false
            referencedRelation: "machines"
            referencedColumns: ["id"]
          },
        ]
      }
      mj_receivable_syncs: {
        Row: {
          as_of: string
          id: string
          summary: NonNullable<Json>
          synced_at: string
          synced_by: string | null
          synced_by_name: string | null
        }
        ComputedFields: never
        Insert: {
          as_of: string
          id?: string
          summary?: NonNullable<Json>
          synced_at?: string
          synced_by?: string | null
          synced_by_name?: string | null
        }
        Update: {
          as_of?: string
          id?: string
          summary?: NonNullable<Json>
          synced_at?: string
          synced_by?: string | null
          synced_by_name?: string | null
        }
        Relationships: []
      }
      nav_favorites: {
        Row: {
          updated_at: string
          urls: string[]
          user_id: string
        }
        ComputedFields: never
        Insert: {
          updated_at?: string
          urls?: string[]
          user_id?: string
        }
        Update: {
          updated_at?: string
          urls?: string[]
          user_id?: string
        }
        Relationships: []
      }
      onsite_visits: {
        Row: {
          address: string | null
          branch: string | null
          category: string | null
          completed_on: string | null
          created_at: string
          created_by: string | null
          customer_id: string | null
          customer_name: string
          detail: string | null
          geocoded_address: string | null
          id: string
          lat: number | null
          lng: number | null
          machine: string | null
          model: string | null
          no_repair_reason: string | null
          phone: string | null
          priority: string | null
          repair_id: string | null
          requested: string | null
          scheduled_on: string | null
          sheet_raw: Json | null
          sheet_row: number | null
          status: string
          technician: string | null
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          address?: string | null
          branch?: string | null
          category?: string | null
          completed_on?: string | null
          created_at?: string
          created_by?: string | null
          customer_id?: string | null
          customer_name: string
          detail?: string | null
          geocoded_address?: string | null
          id?: string
          lat?: number | null
          lng?: number | null
          machine?: string | null
          model?: string | null
          no_repair_reason?: string | null
          phone?: string | null
          priority?: string | null
          repair_id?: string | null
          requested?: string | null
          scheduled_on?: string | null
          sheet_raw?: Json | null
          sheet_row?: number | null
          status?: string
          technician?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          address?: string | null
          branch?: string | null
          category?: string | null
          completed_on?: string | null
          created_at?: string
          created_by?: string | null
          customer_id?: string | null
          customer_name?: string
          detail?: string | null
          geocoded_address?: string | null
          id?: string
          lat?: number | null
          lng?: number | null
          machine?: string | null
          model?: string | null
          no_repair_reason?: string | null
          phone?: string | null
          priority?: string | null
          repair_id?: string | null
          requested?: string | null
          scheduled_on?: string | null
          sheet_raw?: Json | null
          sheet_row?: number | null
          status?: string
          technician?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "onsite_visits_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "onsite_visits_repair_id_fkey"
            columns: ["repair_id"]
            isOneToOne: false
            referencedRelation: "repairs"
            referencedColumns: ["id"]
          },
        ]
      }
      operation_repair_draft_parts: {
        Row: {
          created_at: string | null
          draft_id: string
          for_insurance: boolean
          id: string
          part_code: string | null
          part_name: string
          quantity: number | null
          sent_insurance_repair_id: string | null
          sent_to_insurance_at: string | null
          unit_price: number | null
          used_qty: number | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string | null
          draft_id: string
          for_insurance?: boolean
          id?: string
          part_code?: string | null
          part_name: string
          quantity?: number | null
          sent_insurance_repair_id?: string | null
          sent_to_insurance_at?: string | null
          unit_price?: number | null
          used_qty?: number | null
        }
        Update: {
          created_at?: string | null
          draft_id?: string
          for_insurance?: boolean
          id?: string
          part_code?: string | null
          part_name?: string
          quantity?: number | null
          sent_insurance_repair_id?: string | null
          sent_to_insurance_at?: string | null
          unit_price?: number | null
          used_qty?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "operation_repair_draft_parts_draft_id_fkey"
            columns: ["draft_id"]
            isOneToOne: false
            referencedRelation: "operation_repair_drafts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "operation_repair_draft_parts_sent_insurance_repair_id_fkey"
            columns: ["sent_insurance_repair_id"]
            isOneToOne: false
            referencedRelation: "insurance_repairs"
            referencedColumns: ["id"]
          },
        ]
      }
      operation_repair_drafts: {
        Row: {
          branch: string
          converted_at: string | null
          created_at: string | null
          customer_name: string | null
          description: string | null
          id: string
          is_finalized: boolean | null
          labor_cost: number | null
          machine_type: string | null
          model: string | null
          operating_hours: number | null
          repair_id: string | null
          row_index: number
          technician: string | null
          updated_at: string | null
        }
        ComputedFields: never
        Insert: {
          branch: string
          converted_at?: string | null
          created_at?: string | null
          customer_name?: string | null
          description?: string | null
          id?: string
          is_finalized?: boolean | null
          labor_cost?: number | null
          machine_type?: string | null
          model?: string | null
          operating_hours?: number | null
          repair_id?: string | null
          row_index: number
          technician?: string | null
          updated_at?: string | null
        }
        Update: {
          branch?: string
          converted_at?: string | null
          created_at?: string | null
          customer_name?: string | null
          description?: string | null
          id?: string
          is_finalized?: boolean | null
          labor_cost?: number | null
          machine_type?: string | null
          model?: string | null
          operating_hours?: number | null
          repair_id?: string | null
          row_index?: number
          technician?: string | null
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "operation_repair_drafts_repair_id_fkey"
            columns: ["repair_id"]
            isOneToOne: false
            referencedRelation: "repairs"
            referencedColumns: ["id"]
          },
        ]
      }
      operation_rows: {
        Row: {
          address: string | null
          branch: string
          buyer_customer_id: string | null
          contact_note: string | null
          contacted: string | null
          created_at: string
          created_by: string | null
          customer_name: string | null
          diagnosis: string | null
          dispatch_date: string | null
          entry_date: string | null
          general_work: boolean
          id: string
          insurance_repair_id: string | null
          insurance_work: boolean
          is_completed: boolean
          location: string | null
          machine: string | null
          machine_hours: number | null
          machine_id: string | null
          model: string | null
          notes: string | null
          phone: string | null
          plan_on: string | null
          prep_checks: Json | null
          priority: string
          promised_on: string | null
          quote_amount: number | null
          quote_consent: string | null
          quote_consent_at: string | null
          quote_consent_by: string | null
          quote_consent_how: string | null
          repair_done_date: string | null
          repair_start_date: string | null
          requirements: string | null
          row_index: number
          serial_number: string | null
          source_tab: string
          status_label: string | null
          technician: string | null
          told_at: string | null
          told_by: string | null
          told_what: string | null
          updated_at: string
          updated_by: string | null
          waiting_for: string | null
          work_kind: string | null
          writer: string | null
        }
        ComputedFields: never
        Insert: {
          address?: string | null
          branch: string
          buyer_customer_id?: string | null
          contact_note?: string | null
          contacted?: string | null
          created_at?: string
          created_by?: string | null
          customer_name?: string | null
          diagnosis?: string | null
          dispatch_date?: string | null
          entry_date?: string | null
          general_work?: boolean
          id?: string
          insurance_repair_id?: string | null
          insurance_work?: boolean
          is_completed?: boolean
          location?: string | null
          machine?: string | null
          machine_hours?: number | null
          machine_id?: string | null
          model?: string | null
          notes?: string | null
          phone?: string | null
          plan_on?: string | null
          prep_checks?: Json | null
          priority?: string
          promised_on?: string | null
          quote_amount?: number | null
          quote_consent?: string | null
          quote_consent_at?: string | null
          quote_consent_by?: string | null
          quote_consent_how?: string | null
          repair_done_date?: string | null
          repair_start_date?: string | null
          requirements?: string | null
          row_index: number
          serial_number?: string | null
          source_tab?: string
          status_label?: string | null
          technician?: string | null
          told_at?: string | null
          told_by?: string | null
          told_what?: string | null
          updated_at?: string
          updated_by?: string | null
          waiting_for?: string | null
          work_kind?: string | null
          writer?: string | null
        }
        Update: {
          address?: string | null
          branch?: string
          buyer_customer_id?: string | null
          contact_note?: string | null
          contacted?: string | null
          created_at?: string
          created_by?: string | null
          customer_name?: string | null
          diagnosis?: string | null
          dispatch_date?: string | null
          entry_date?: string | null
          general_work?: boolean
          id?: string
          insurance_repair_id?: string | null
          insurance_work?: boolean
          is_completed?: boolean
          location?: string | null
          machine?: string | null
          machine_hours?: number | null
          machine_id?: string | null
          model?: string | null
          notes?: string | null
          phone?: string | null
          plan_on?: string | null
          prep_checks?: Json | null
          priority?: string
          promised_on?: string | null
          quote_amount?: number | null
          quote_consent?: string | null
          quote_consent_at?: string | null
          quote_consent_by?: string | null
          quote_consent_how?: string | null
          repair_done_date?: string | null
          repair_start_date?: string | null
          requirements?: string | null
          row_index?: number
          serial_number?: string | null
          source_tab?: string
          status_label?: string | null
          technician?: string | null
          told_at?: string | null
          told_by?: string | null
          told_what?: string | null
          updated_at?: string
          updated_by?: string | null
          waiting_for?: string | null
          work_kind?: string | null
          writer?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "operation_rows_buyer_customer_id_fkey"
            columns: ["buyer_customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "operation_rows_insurance_repair_id_fkey"
            columns: ["insurance_repair_id"]
            isOneToOne: false
            referencedRelation: "insurance_repairs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "operation_rows_machine_id_fkey"
            columns: ["machine_id"]
            isOneToOne: false
            referencedRelation: "machines"
            referencedColumns: ["id"]
          },
        ]
      }
      overtime_payout_signatures: {
        Row: {
          bonus_amount: number | null
          created_at: string
          employee_id: string | null
          employee_name: string
          hours: number | null
          id: string
          is_paid: boolean
          notes: string | null
          overtime_amount: number | null
          paid_amount: number | null
          paid_at: string | null
          paid_by: string | null
          paid_by_name: string | null
          period_end: string | null
          period_start: string | null
          previous: NonNullable<Json>
          row_index: number
          sheet_synced_at: string | null
          sheet_tab: string
          signature_data: string | null
          signed_at: string | null
          signed_by: string | null
          total_amount: number | null
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          bonus_amount?: number | null
          created_at?: string
          employee_id?: string | null
          employee_name: string
          hours?: number | null
          id?: string
          is_paid?: boolean
          notes?: string | null
          overtime_amount?: number | null
          paid_amount?: number | null
          paid_at?: string | null
          paid_by?: string | null
          paid_by_name?: string | null
          period_end?: string | null
          period_start?: string | null
          previous?: NonNullable<Json>
          row_index: number
          sheet_synced_at?: string | null
          sheet_tab: string
          signature_data?: string | null
          signed_at?: string | null
          signed_by?: string | null
          total_amount?: number | null
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          bonus_amount?: number | null
          created_at?: string
          employee_id?: string | null
          employee_name?: string
          hours?: number | null
          id?: string
          is_paid?: boolean
          notes?: string | null
          overtime_amount?: number | null
          paid_amount?: number | null
          paid_at?: string | null
          paid_by?: string | null
          paid_by_name?: string | null
          period_end?: string | null
          period_start?: string | null
          previous?: NonNullable<Json>
          row_index?: number
          sheet_synced_at?: string | null
          sheet_tab?: string
          signature_data?: string | null
          signed_at?: string | null
          signed_by?: string | null
          total_amount?: number | null
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "overtime_payout_signatures_employee_id_fkey"
            columns: ["employee_id"]
            isOneToOne: false
            referencedRelation: "employees"
            referencedColumns: ["id"]
          },
        ]
      }
      overtime_settlements: {
        Row: {
          bonus_amount: number
          created_at: string
          employee_id: string
          hourly_rate: number
          id: string
          notes: string | null
          period_end: string
          period_start: string
          settled_by: string | null
          total_overtime_minutes: number
          total_payment: number
        }
        ComputedFields: never
        Insert: {
          bonus_amount?: number
          created_at?: string
          employee_id: string
          hourly_rate?: number
          id?: string
          notes?: string | null
          period_end: string
          period_start: string
          settled_by?: string | null
          total_overtime_minutes?: number
          total_payment?: number
        }
        Update: {
          bonus_amount?: number
          created_at?: string
          employee_id?: string
          hourly_rate?: number
          id?: string
          notes?: string | null
          period_end?: string
          period_start?: string
          settled_by?: string | null
          total_overtime_minutes?: number
          total_payment?: number
        }
        Relationships: [
          {
            foreignKeyName: "overtime_settlements_employee_id_fkey"
            columns: ["employee_id"]
            isOneToOne: false
            referencedRelation: "employees"
            referencedColumns: ["id"]
          },
        ]
      }
      part_code_links: {
        Row: {
          created_at: string
          created_by: string | null
          id: string
          kind: string
          new_code: string
          note: string | null
          old_code: string
          source: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          id?: string
          kind?: string
          new_code: string
          note?: string | null
          old_code: string
          source?: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          id?: string
          kind?: string
          new_code?: string
          note?: string | null
          old_code?: string
          source?: string
        }
        Relationships: []
      }
      part_hold_items: {
        Row: {
          hold_id: string
          id: string
          part_code: string
          part_name: string
          quantity: number
        }
        ComputedFields: never
        Insert: {
          hold_id: string
          id?: string
          part_code: string
          part_name?: string
          quantity: number
        }
        Update: {
          hold_id?: string
          id?: string
          part_code?: string
          part_name?: string
          quantity?: number
        }
        Relationships: [
          {
            foreignKeyName: "part_hold_items_hold_id_fkey"
            columns: ["hold_id"]
            isOneToOne: false
            referencedRelation: "part_holds"
            referencedColumns: ["id"]
          },
        ]
      }
      part_holds: {
        Row: {
          assignee: string | null
          branch: string
          closed_at: string | null
          closed_by: string | null
          created_at: string
          created_by: string | null
          customer_id: string | null
          customer_name: string | null
          id: string
          photo_paths: string[]
          purpose: string
          spot: string | null
          status: string
        }
        ComputedFields: never
        Insert: {
          assignee?: string | null
          branch: string
          closed_at?: string | null
          closed_by?: string | null
          created_at?: string
          created_by?: string | null
          customer_id?: string | null
          customer_name?: string | null
          id?: string
          photo_paths?: string[]
          purpose?: string
          spot?: string | null
          status?: string
        }
        Update: {
          assignee?: string | null
          branch?: string
          closed_at?: string | null
          closed_by?: string | null
          created_at?: string
          created_by?: string | null
          customer_id?: string | null
          customer_name?: string | null
          id?: string
          photo_paths?: string[]
          purpose?: string
          spot?: string | null
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "part_holds_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
        ]
      }
      part_order_items: {
        Row: {
          created_at: string
          id: string
          notes: string | null
          order_id: string
          part_code: string | null
          part_name: string
          quantity: number
          unit_price: number | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          notes?: string | null
          order_id: string
          part_code?: string | null
          part_name: string
          quantity?: number
          unit_price?: number | null
          updated_at?: string
        }
        Update: {
          created_at?: string
          id?: string
          notes?: string | null
          order_id?: string
          part_code?: string | null
          part_name?: string
          quantity?: number
          unit_price?: number | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "part_order_items_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "part_orders"
            referencedColumns: ["id"]
          },
        ]
      }
      part_orders: {
        Row: {
          branch: string
          created_at: string
          customer_id: string | null
          customer_name: string | null
          customer_phone: string | null
          delivered_at: string | null
          handed_over_at: string | null
          id: string
          machine_id: string | null
          notes: string | null
          order_date: string
          requester: string | null
          shipped_at: string | null
          status: string
          updated_at: string
          updated_by: string | null
          vendor_id: string | null
        }
        ComputedFields: never
        Insert: {
          branch?: string
          created_at?: string
          customer_id?: string | null
          customer_name?: string | null
          customer_phone?: string | null
          delivered_at?: string | null
          handed_over_at?: string | null
          id?: string
          machine_id?: string | null
          notes?: string | null
          order_date?: string
          requester?: string | null
          shipped_at?: string | null
          status?: string
          updated_at?: string
          updated_by?: string | null
          vendor_id?: string | null
        }
        Update: {
          branch?: string
          created_at?: string
          customer_id?: string | null
          customer_name?: string | null
          customer_phone?: string | null
          delivered_at?: string | null
          handed_over_at?: string | null
          id?: string
          machine_id?: string | null
          notes?: string | null
          order_date?: string
          requester?: string | null
          shipped_at?: string | null
          status?: string
          updated_at?: string
          updated_by?: string | null
          vendor_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "part_orders_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "part_orders_machine_id_fkey"
            columns: ["machine_id"]
            isOneToOne: false
            referencedRelation: "machines"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "part_orders_vendor_id_fkey"
            columns: ["vendor_id"]
            isOneToOne: false
            referencedRelation: "vendors"
            referencedColumns: ["id"]
          },
        ]
      }
      part_receipt_items: {
        Row: {
          alt_part_code: string | null
          amount: number
          created_at: string
          id: string
          line_no: number
          location: string | null
          part_code: string
          part_name: string
          price_basis: string | null
          quantity: number
          receipt_id: string
          received_at: string | null
          received_by: string | null
          received_location: string | null
          received_qty: number | null
          status: string
          unit_price: number
        }
        ComputedFields: never
        Insert: {
          alt_part_code?: string | null
          amount?: number
          created_at?: string
          id?: string
          line_no?: number
          location?: string | null
          part_code: string
          part_name?: string
          price_basis?: string | null
          quantity: number
          receipt_id: string
          received_at?: string | null
          received_by?: string | null
          received_location?: string | null
          received_qty?: number | null
          status?: string
          unit_price?: number
        }
        Update: {
          alt_part_code?: string | null
          amount?: number
          created_at?: string
          id?: string
          line_no?: number
          location?: string | null
          part_code?: string
          part_name?: string
          price_basis?: string | null
          quantity?: number
          receipt_id?: string
          received_at?: string | null
          received_by?: string | null
          received_location?: string | null
          received_qty?: number | null
          status?: string
          unit_price?: number
        }
        Relationships: [
          {
            foreignKeyName: "part_receipt_items_receipt_id_fkey"
            columns: ["receipt_id"]
            isOneToOne: false
            referencedRelation: "part_receipts"
            referencedColumns: ["id"]
          },
        ]
      }
      part_receipts: {
        Row: {
          branch: string
          business_number: string | null
          completed_at: string | null
          completed_by: string | null
          created_at: string
          created_by: string | null
          doc_date: string
          doc_number: string | null
          expense_group: string | null
          file_path: string | null
          id: string
          notes: string | null
          payment_status: string
          photo_paths: string[]
          source: string
          statement_balance: number | null
          status: string
          supply_amount: number | null
          total_amount: number | null
          updated_at: string
          vat_amount: number | null
          vendor_id: string | null
          vendor_name: string | null
        }
        ComputedFields: never
        Insert: {
          branch?: string
          business_number?: string | null
          completed_at?: string | null
          completed_by?: string | null
          created_at?: string
          created_by?: string | null
          doc_date?: string
          doc_number?: string | null
          expense_group?: string | null
          file_path?: string | null
          id?: string
          notes?: string | null
          payment_status?: string
          photo_paths?: string[]
          source?: string
          statement_balance?: number | null
          status?: string
          supply_amount?: number | null
          total_amount?: number | null
          updated_at?: string
          vat_amount?: number | null
          vendor_id?: string | null
          vendor_name?: string | null
        }
        Update: {
          branch?: string
          business_number?: string | null
          completed_at?: string | null
          completed_by?: string | null
          created_at?: string
          created_by?: string | null
          doc_date?: string
          doc_number?: string | null
          expense_group?: string | null
          file_path?: string | null
          id?: string
          notes?: string | null
          payment_status?: string
          photo_paths?: string[]
          source?: string
          statement_balance?: number | null
          status?: string
          supply_amount?: number | null
          total_amount?: number | null
          updated_at?: string
          vat_amount?: number | null
          vendor_id?: string | null
          vendor_name?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "part_receipts_vendor_id_fkey"
            columns: ["vendor_id"]
            isOneToOne: false
            referencedRelation: "vendors"
            referencedColumns: ["id"]
          },
        ]
      }
      part_sale_items: {
        Row: {
          branch: string
          created_at: string
          id: string
          part_code: string
          part_name: string
          quantity: number
          sale_id: string
          unit_price: number
        }
        ComputedFields: never
        Insert: {
          branch: string
          created_at?: string
          id?: string
          part_code: string
          part_name?: string
          quantity: number
          sale_id: string
          unit_price?: number
        }
        Update: {
          branch?: string
          created_at?: string
          id?: string
          part_code?: string
          part_name?: string
          quantity?: number
          sale_id?: string
          unit_price?: number
        }
        Relationships: [
          {
            foreignKeyName: "part_sale_items_sale_id_fkey"
            columns: ["sale_id"]
            isOneToOne: false
            referencedRelation: "part_sales"
            referencedColumns: ["id"]
          },
        ]
      }
      part_sales: {
        Row: {
          branch: string
          buyer_name: string | null
          buyer_phone: string | null
          created_at: string
          created_by: string | null
          customer_id: string | null
          discount: number
          id: string
          notes: string | null
          paid_amount: number
          payment_method: string | null
          payment_mode: string
          sale_date: string
          subtotal: number
          total_amount: number
          updated_at: string
          walkin: boolean
        }
        ComputedFields: never
        Insert: {
          branch?: string
          buyer_name?: string | null
          buyer_phone?: string | null
          created_at?: string
          created_by?: string | null
          customer_id?: string | null
          discount?: number
          id?: string
          notes?: string | null
          paid_amount?: number
          payment_method?: string | null
          payment_mode?: string
          sale_date?: string
          subtotal?: number
          total_amount?: number
          updated_at?: string
          walkin?: boolean
        }
        Update: {
          branch?: string
          buyer_name?: string | null
          buyer_phone?: string | null
          created_at?: string
          created_by?: string | null
          customer_id?: string | null
          discount?: number
          id?: string
          notes?: string | null
          paid_amount?: number
          payment_method?: string | null
          payment_mode?: string
          sale_date?: string
          subtotal?: number
          total_amount?: number
          updated_at?: string
          walkin?: boolean
        }
        Relationships: [
          {
            foreignKeyName: "part_sales_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
        ]
      }
      part_tips: {
        Row: {
          content: string
          created_at: string
          created_by: string | null
          id: string
          part_code: string
          part_name: string | null
          photo_paths: string[]
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          content: string
          created_at?: string
          created_by?: string | null
          id?: string
          part_code: string
          part_name?: string | null
          photo_paths?: string[]
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          content?: string
          created_at?: string
          created_by?: string | null
          id?: string
          part_code?: string
          part_name?: string | null
          photo_paths?: string[]
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: []
      }
      part_transfer_items: {
        Row: {
          from_qty_after: number | null
          id: string
          part_code: string
          part_name: string
          quantity: number
          to_location: string | null
          to_qty_after: number | null
          transfer_id: string
        }
        ComputedFields: never
        Insert: {
          from_qty_after?: number | null
          id?: string
          part_code: string
          part_name?: string
          quantity: number
          to_location?: string | null
          to_qty_after?: number | null
          transfer_id: string
        }
        Update: {
          from_qty_after?: number | null
          id?: string
          part_code?: string
          part_name?: string
          quantity?: number
          to_location?: string | null
          to_qty_after?: number | null
          transfer_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "part_transfer_items_transfer_id_fkey"
            columns: ["transfer_id"]
            isOneToOne: false
            referencedRelation: "part_transfers"
            referencedColumns: ["id"]
          },
        ]
      }
      part_transfers: {
        Row: {
          created_at: string
          from_branch: string
          id: string
          memo: string | null
          moved_by: string | null
          moved_by_name: string | null
          to_branch: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          from_branch: string
          id?: string
          memo?: string | null
          moved_by?: string | null
          moved_by_name?: string | null
          to_branch: string
        }
        Update: {
          created_at?: string
          from_branch?: string
          id?: string
          memo?: string | null
          moved_by?: string | null
          moved_by_name?: string | null
          to_branch?: string
        }
        Relationships: []
      }
      parts: {
        Row: {
          created_at: string
          id: string
          notes: string | null
          part_name: string
          part_number: string
          unit: string | null
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          notes?: string | null
          part_name: string
          part_number: string
          unit?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          created_at?: string
          id?: string
          notes?: string | null
          part_name?: string
          part_number?: string
          unit?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: []
      }
      pay_items: {
        Row: {
          active: boolean
          code: string
          hint: string | null
          how: string
          min_wage: boolean
          name: string
          ordinary: boolean
          side: string
          sort: number
          tax_free: string | null
          unchecked: boolean
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          code: string
          hint?: string | null
          how: string
          min_wage?: boolean
          name: string
          ordinary?: boolean
          side: string
          sort?: number
          tax_free?: string | null
          unchecked?: boolean
          updated_at?: string
        }
        Update: {
          active?: boolean
          code?: string
          hint?: string | null
          how?: string
          min_wage?: boolean
          name?: string
          ordinary?: boolean
          side?: string
          sort?: number
          tax_free?: string | null
          unchecked?: boolean
          updated_at?: string
        }
        Relationships: []
      }
      payroll_company_settings: {
        Row: {
          account_note: string | null
          company_id: string
          filer: string
          first_month: string
          holiday_shift: string
          ot_basis: string
          pay_day: number
          pay_month_offset: number
          updated_at: string
          updated_by_name: string | null
          withholding_cycle: string
        }
        ComputedFields: never
        Insert: {
          account_note?: string | null
          company_id: string
          filer?: string
          first_month: string
          holiday_shift?: string
          ot_basis?: string
          pay_day: number
          pay_month_offset?: number
          updated_at?: string
          updated_by_name?: string | null
          withholding_cycle?: string
        }
        Update: {
          account_note?: string | null
          company_id?: string
          filer?: string
          first_month?: string
          holiday_shift?: string
          ot_basis?: string
          pay_day?: number
          pay_month_offset?: number
          updated_at?: string
          updated_by_name?: string | null
          withholding_cycle?: string
        }
        Relationships: [
          {
            foreignKeyName: "payroll_company_settings_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: true
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
        ]
      }
      payroll_compare: {
        Row: {
          amounts: NonNullable<Json>
          by_name: string | null
          employee_id: string
          reason: string | null
          run_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          amounts: NonNullable<Json>
          by_name?: string | null
          employee_id: string
          reason?: string | null
          run_id: string
          updated_at?: string
        }
        Update: {
          amounts?: NonNullable<Json>
          by_name?: string | null
          employee_id?: string
          reason?: string | null
          run_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "payroll_compare_employee_id_fkey"
            columns: ["employee_id"]
            isOneToOne: false
            referencedRelation: "employees"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payroll_compare_run_id_fkey"
            columns: ["run_id"]
            isOneToOne: false
            referencedRelation: "payroll_runs"
            referencedColumns: ["id"]
          },
        ]
      }
      payroll_log: {
        Row: {
          action: string
          actor: string | null
          actor_name: string | null
          at: string
          detail: Json | null
          employee_id: string | null
          id: number
          note: string | null
          run_id: string | null
        }
        ComputedFields: never
        Insert: {
          action: string
          actor?: string | null
          actor_name?: string | null
          at?: string
          detail?: Json | null
          employee_id?: string | null
          id?: never
          note?: string | null
          run_id?: string | null
        }
        Update: {
          action?: string
          actor?: string | null
          actor_name?: string | null
          at?: string
          detail?: Json | null
          employee_id?: string | null
          id?: never
          note?: string | null
          run_id?: string | null
        }
        Relationships: []
      }
      payroll_payments: {
        Row: {
          amount: number
          bank_transaction_id: string | null
          by_hand: boolean
          created_at: string
          created_by_name: string | null
          id: string
          method: string
          paid_on: string
          remit_id: string | null
          slip_id: string | null
        }
        ComputedFields: never
        Insert: {
          amount: number
          bank_transaction_id?: string | null
          by_hand?: boolean
          created_at?: string
          created_by_name?: string | null
          id?: string
          method: string
          paid_on: string
          remit_id?: string | null
          slip_id?: string | null
        }
        Update: {
          amount?: number
          bank_transaction_id?: string | null
          by_hand?: boolean
          created_at?: string
          created_by_name?: string | null
          id?: string
          method?: string
          paid_on?: string
          remit_id?: string | null
          slip_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "payroll_payments_bank_transaction_id_fkey"
            columns: ["bank_transaction_id"]
            isOneToOne: false
            referencedRelation: "bank_transactions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payroll_payments_remit_id_fkey"
            columns: ["remit_id"]
            isOneToOne: false
            referencedRelation: "payroll_remits"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payroll_payments_slip_id_fkey"
            columns: ["slip_id"]
            isOneToOne: false
            referencedRelation: "payroll_slips"
            referencedColumns: ["id"]
          },
        ]
      }
      payroll_rates: {
        Row: {
          amount: number | null
          base_max: number | null
          base_min: number | null
          checked_on: string | null
          co_rate: number | null
          company_id: string | null
          emp_rate: number | null
          fee_max: number | null
          fee_min: number | null
          id: string
          kind: string
          note: string | null
          source_url: string | null
          starts_on: string
          status: string
          updated_at: string
          updated_by_name: string | null
          valid_to: string | null
        }
        ComputedFields: never
        Insert: {
          amount?: number | null
          base_max?: number | null
          base_min?: number | null
          checked_on?: string | null
          co_rate?: number | null
          company_id?: string | null
          emp_rate?: number | null
          fee_max?: number | null
          fee_min?: number | null
          id?: string
          kind: string
          note?: string | null
          source_url?: string | null
          starts_on: string
          status?: string
          updated_at?: string
          updated_by_name?: string | null
          valid_to?: string | null
        }
        Update: {
          amount?: number | null
          base_max?: number | null
          base_min?: number | null
          checked_on?: string | null
          co_rate?: number | null
          company_id?: string | null
          emp_rate?: number | null
          fee_max?: number | null
          fee_min?: number | null
          id?: string
          kind?: string
          note?: string | null
          source_url?: string | null
          starts_on?: string
          status?: string
          updated_at?: string
          updated_by_name?: string | null
          valid_to?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "payroll_rates_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
        ]
      }
      payroll_remits: {
        Row: {
          base_month: string
          billed: number | null
          company_id: string
          company_part: number
          diff_note: string | null
          due_on: string
          employee_part: number
          id: string
          kind: string
        }
        ComputedFields: never
        Insert: {
          base_month: string
          billed?: number | null
          company_id: string
          company_part?: number
          diff_note?: string | null
          due_on: string
          employee_part?: number
          id?: string
          kind: string
        }
        Update: {
          base_month?: string
          billed?: number | null
          company_id?: string
          company_part?: number
          diff_note?: string | null
          due_on?: string
          employee_part?: number
          id?: string
          kind?: string
        }
        Relationships: [
          {
            foreignKeyName: "payroll_remits_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
        ]
      }
      payroll_runs: {
        Row: {
          basis: string
          built_at: string
          closing_id: string | null
          closing_rev: number | null
          company_cost: number
          company_id: string
          confirmed_at: string | null
          confirmed_by_name: string | null
          created_at: string
          deducted: number
          gross: number
          head_count: number
          id: string
          kind: string
          net: number
          note: string | null
          parent_run_id: string | null
          pay_date: string
          pay_month: string
          rev: number
          status: string
          tax_free: number
        }
        ComputedFields: never
        Insert: {
          basis?: string
          built_at?: string
          closing_id?: string | null
          closing_rev?: number | null
          company_cost?: number
          company_id: string
          confirmed_at?: string | null
          confirmed_by_name?: string | null
          created_at?: string
          deducted?: number
          gross?: number
          head_count?: number
          id?: string
          kind?: string
          net?: number
          note?: string | null
          parent_run_id?: string | null
          pay_date: string
          pay_month: string
          rev?: number
          status?: string
          tax_free?: number
        }
        Update: {
          basis?: string
          built_at?: string
          closing_id?: string | null
          closing_rev?: number | null
          company_cost?: number
          company_id?: string
          confirmed_at?: string | null
          confirmed_by_name?: string | null
          created_at?: string
          deducted?: number
          gross?: number
          head_count?: number
          id?: string
          kind?: string
          net?: number
          note?: string | null
          parent_run_id?: string | null
          pay_date?: string
          pay_month?: string
          rev?: number
          status?: string
          tax_free?: number
        }
        Relationships: [
          {
            foreignKeyName: "payroll_runs_closing_id_fkey"
            columns: ["closing_id"]
            isOneToOne: false
            referencedRelation: "work_closings"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payroll_runs_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payroll_runs_parent_run_id_fkey"
            columns: ["parent_run_id"]
            isOneToOne: false
            referencedRelation: "payroll_runs"
            referencedColumns: ["id"]
          },
        ]
      }
      payroll_skips: {
        Row: {
          employee_id: string
          reason: string
          set_by_name: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          employee_id: string
          reason: string
          set_by_name?: string | null
          updated_at?: string
        }
        Update: {
          employee_id?: string
          reason?: string
          set_by_name?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "payroll_skips_employee_id_fkey"
            columns: ["employee_id"]
            isOneToOne: true
            referencedRelation: "employees"
            referencedColumns: ["id"]
          },
        ]
      }
      payroll_slip_lines: {
        Row: {
          amount: number
          calc_amount: number
          filled: boolean
          fix_reason: string | null
          formula: string | null
          id: string
          item_code: string
          manual: boolean
          name: string
          qty: number | null
          seq: number
          side: string
          slip_id: string
          sort: number
          tax_free_amount: number
          unit: string | null
        }
        ComputedFields: never
        Insert: {
          amount?: number
          calc_amount?: number
          filled?: boolean
          fix_reason?: string | null
          formula?: string | null
          id?: string
          item_code: string
          manual?: boolean
          name: string
          qty?: number | null
          seq?: number
          side: string
          slip_id: string
          sort?: number
          tax_free_amount?: number
          unit?: string | null
        }
        Update: {
          amount?: number
          calc_amount?: number
          filled?: boolean
          fix_reason?: string | null
          formula?: string | null
          id?: string
          item_code?: string
          manual?: boolean
          name?: string
          qty?: number | null
          seq?: number
          side?: string
          slip_id?: string
          sort?: number
          tax_free_amount?: number
          unit?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "payroll_slip_lines_item_code_fkey"
            columns: ["item_code"]
            isOneToOne: false
            referencedRelation: "pay_items"
            referencedColumns: ["code"]
          },
          {
            foreignKeyName: "payroll_slip_lines_slip_id_fkey"
            columns: ["slip_id"]
            isOneToOne: false
            referencedRelation: "payroll_slips"
            referencedColumns: ["id"]
          },
        ]
      }
      payroll_slips: {
        Row: {
          absent_min: number
          answer: string | null
          answered_at: string | null
          answered_by_name: string | null
          birth_date: string | null
          branch: string | null
          company_cost: number
          deducted: number
          emp_name: string
          emp_no: string
          employee_id: string
          first_viewed_at: string | null
          gross: number
          hol_min: number
          hol_over_min: number
          hourly_wage: number
          id: string
          issued_at: string | null
          issued_by_name: string | null
          issued_how: string | null
          job: string | null
          join_date: string | null
          kind: string | null
          law_pay: number
          memo: string | null
          monthly_hours: number
          net: number
          night_min: number
          old_pay: number
          ordinary_pay: number
          ot_min: number
          parent_slip_id: string | null
          period_from: string | null
          period_to: string | null
          question: string | null
          question_at: string | null
          real_min: number
          run_id: string
          tax_free: number
          terms_id: string | null
          work_days: number
        }
        ComputedFields: never
        Insert: {
          absent_min?: number
          answer?: string | null
          answered_at?: string | null
          answered_by_name?: string | null
          birth_date?: string | null
          branch?: string | null
          company_cost?: number
          deducted?: number
          emp_name: string
          emp_no: string
          employee_id: string
          first_viewed_at?: string | null
          gross?: number
          hol_min?: number
          hol_over_min?: number
          hourly_wage?: number
          id?: string
          issued_at?: string | null
          issued_by_name?: string | null
          issued_how?: string | null
          job?: string | null
          join_date?: string | null
          kind?: string | null
          law_pay?: number
          memo?: string | null
          monthly_hours?: number
          net?: number
          night_min?: number
          old_pay?: number
          ordinary_pay?: number
          ot_min?: number
          parent_slip_id?: string | null
          period_from?: string | null
          period_to?: string | null
          question?: string | null
          question_at?: string | null
          real_min?: number
          run_id: string
          tax_free?: number
          terms_id?: string | null
          work_days?: number
        }
        Update: {
          absent_min?: number
          answer?: string | null
          answered_at?: string | null
          answered_by_name?: string | null
          birth_date?: string | null
          branch?: string | null
          company_cost?: number
          deducted?: number
          emp_name?: string
          emp_no?: string
          employee_id?: string
          first_viewed_at?: string | null
          gross?: number
          hol_min?: number
          hol_over_min?: number
          hourly_wage?: number
          id?: string
          issued_at?: string | null
          issued_by_name?: string | null
          issued_how?: string | null
          job?: string | null
          join_date?: string | null
          kind?: string | null
          law_pay?: number
          memo?: string | null
          monthly_hours?: number
          net?: number
          night_min?: number
          old_pay?: number
          ordinary_pay?: number
          ot_min?: number
          parent_slip_id?: string | null
          period_from?: string | null
          period_to?: string | null
          question?: string | null
          question_at?: string | null
          real_min?: number
          run_id?: string
          tax_free?: number
          terms_id?: string | null
          work_days?: number
        }
        Relationships: [
          {
            foreignKeyName: "payroll_slips_employee_id_fkey"
            columns: ["employee_id"]
            isOneToOne: false
            referencedRelation: "employees"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payroll_slips_parent_slip_id_fkey"
            columns: ["parent_slip_id"]
            isOneToOne: false
            referencedRelation: "payroll_slips"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payroll_slips_run_id_fkey"
            columns: ["run_id"]
            isOneToOne: false
            referencedRelation: "payroll_runs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payroll_slips_terms_id_fkey"
            columns: ["terms_id"]
            isOneToOne: false
            referencedRelation: "employee_pay_terms"
            referencedColumns: ["id"]
          },
        ]
      }
      payroll_viewers: {
        Row: {
          added_at: string
          added_by_name: string | null
          level: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          added_at?: string
          added_by_name?: string | null
          level?: string
          user_id: string
        }
        Update: {
          added_at?: string
          added_by_name?: string | null
          level?: string
          user_id?: string
        }
        Relationships: []
      }
      photo_part_marks: {
        Row: {
          callout_no: string | null
          confirmed_at: string | null
          confirmed_by: string | null
          confirmed_by_name: string | null
          created_at: string
          created_by: string | null
          created_by_name: string | null
          diagram_id: string | null
          h: number | null
          id: string
          note: string | null
          part_code: string
          part_name: string | null
          photo_id: string
          sheet_h: number | null
          sheet_w: number | null
          sheet_x: number | null
          sheet_y: number | null
          status: string
          updated_at: string
          w: number | null
          x: number
          y: number
        }
        ComputedFields: never
        Insert: {
          callout_no?: string | null
          confirmed_at?: string | null
          confirmed_by?: string | null
          confirmed_by_name?: string | null
          created_at?: string
          created_by?: string | null
          created_by_name?: string | null
          diagram_id?: string | null
          h?: number | null
          id?: string
          note?: string | null
          part_code: string
          part_name?: string | null
          photo_id: string
          sheet_h?: number | null
          sheet_w?: number | null
          sheet_x?: number | null
          sheet_y?: number | null
          status?: string
          updated_at?: string
          w?: number | null
          x: number
          y: number
        }
        Update: {
          callout_no?: string | null
          confirmed_at?: string | null
          confirmed_by?: string | null
          confirmed_by_name?: string | null
          created_at?: string
          created_by?: string | null
          created_by_name?: string | null
          diagram_id?: string | null
          h?: number | null
          id?: string
          note?: string | null
          part_code?: string
          part_name?: string | null
          photo_id?: string
          sheet_h?: number | null
          sheet_w?: number | null
          sheet_x?: number | null
          sheet_y?: number | null
          status?: string
          updated_at?: string
          w?: number | null
          x?: number
          y?: number
        }
        Relationships: [
          {
            foreignKeyName: "photo_part_marks_diagram_id_fkey"
            columns: ["diagram_id"]
            isOneToOne: false
            referencedRelation: "diagrams"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "photo_part_marks_photo_id_fkey"
            columns: ["photo_id"]
            isOneToOne: false
            referencedRelation: "diagrams"
            referencedColumns: ["id"]
          },
        ]
      }
      price_book_viewers: {
        Row: {
          added_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          added_at?: string
          user_id: string
        }
        Update: {
          added_at?: string
          user_id?: string
        }
        Relationships: []
      }
      privacy_items: {
        Row: {
          action: string
          checked: string
          decided_by: string | null
          decided_on: string | null
          keep_days: number | null
          keep_note: string
          key: string
          min_days: number | null
          place: string
          purpose: string
          sort: number
          source_url: string | null
          title: string
          url: string | null
          what: string
        }
        ComputedFields: never
        Insert: {
          action: string
          checked?: string
          decided_by?: string | null
          decided_on?: string | null
          keep_days?: number | null
          keep_note?: string
          key: string
          min_days?: number | null
          place: string
          purpose: string
          sort: number
          source_url?: string | null
          title: string
          url?: string | null
          what: string
        }
        Update: {
          action?: string
          checked?: string
          decided_by?: string | null
          decided_on?: string | null
          keep_days?: number | null
          keep_note?: string
          key?: string
          min_days?: number | null
          place?: string
          purpose?: string
          sort?: number
          source_url?: string | null
          title?: string
          url?: string | null
          what?: string
        }
        Relationships: []
      }
      privacy_processors: {
        Row: {
          checked_by_name: string | null
          checked_on: string | null
          contract: boolean | null
          data: string
          id: string
          is_active: boolean
          keep_note: string
          name: string
          note: string | null
          place: string
          sort: number
          work: string
        }
        ComputedFields: never
        Insert: {
          checked_by_name?: string | null
          checked_on?: string | null
          contract?: boolean | null
          data: string
          id?: string
          is_active?: boolean
          keep_note?: string
          name: string
          note?: string | null
          place?: string
          sort?: number
          work: string
        }
        Update: {
          checked_by_name?: string | null
          checked_on?: string | null
          contract?: boolean | null
          data?: string
          id?: string
          is_active?: boolean
          keep_note?: string
          name?: string
          note?: string | null
          place?: string
          sort?: number
          work?: string
        }
        Relationships: []
      }
      privacy_runs: {
        Row: {
          actor: string | null
          actor_name: string | null
          at: string
          detail: string | null
          id: number
          item: string
          picked: number
          reason: string
          removed: number
          title: string
        }
        ComputedFields: never
        Insert: {
          actor?: string | null
          actor_name?: string | null
          at?: string
          detail?: string | null
          id?: never
          item: string
          picked: number
          reason: string
          removed: number
          title: string
        }
        Update: {
          actor?: string | null
          actor_name?: string | null
          at?: string
          detail?: string | null
          id?: never
          item?: string
          picked?: number
          reason?: string
          removed?: number
          title?: string
        }
        Relationships: []
      }
      profiles: {
        Row: {
          branch: string | null
          created_at: string
          display_name: string | null
          email: string | null
          id: string
          memo: string | null
          phone: string | null
          team: string | null
        }
        ComputedFields: never
        Insert: {
          branch?: string | null
          created_at?: string
          display_name?: string | null
          email?: string | null
          id: string
          memo?: string | null
          phone?: string | null
          team?: string | null
        }
        Update: {
          branch?: string | null
          created_at?: string
          display_name?: string | null
          email?: string | null
          id?: string
          memo?: string | null
          phone?: string | null
          team?: string | null
        }
        Relationships: []
      }
      purchase_items: {
        Row: {
          alt_part_code: string | null
          amount: number
          catalog_id: string | null
          expense_category: string | null
          id: string
          item_kind: string
          line_no: number
          machine_id: string | null
          name: string
          part_code: string | null
          price_basis: string | null
          purchase_id: string
          quantity: number
          spec: string | null
          unit_price: number
        }
        ComputedFields: never
        Insert: {
          alt_part_code?: string | null
          amount?: number
          catalog_id?: string | null
          expense_category?: string | null
          id?: string
          item_kind?: string
          line_no?: number
          machine_id?: string | null
          name?: string
          part_code?: string | null
          price_basis?: string | null
          purchase_id: string
          quantity?: number
          spec?: string | null
          unit_price?: number
        }
        Update: {
          alt_part_code?: string | null
          amount?: number
          catalog_id?: string | null
          expense_category?: string | null
          id?: string
          item_kind?: string
          line_no?: number
          machine_id?: string | null
          name?: string
          part_code?: string | null
          price_basis?: string | null
          purchase_id?: string
          quantity?: number
          spec?: string | null
          unit_price?: number
        }
        Relationships: [
          {
            foreignKeyName: "purchase_items_catalog_id_fkey"
            columns: ["catalog_id"]
            isOneToOne: false
            referencedRelation: "attachment_catalog"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "purchase_items_machine_id_fkey"
            columns: ["machine_id"]
            isOneToOne: false
            referencedRelation: "machines"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "purchase_items_purchase_id_fkey"
            columns: ["purchase_id"]
            isOneToOne: false
            referencedRelation: "purchases"
            referencedColumns: ["id"]
          },
        ]
      }
      purchases: {
        Row: {
          branch: string | null
          business_number: string | null
          card_id: string | null
          created_at: string
          created_by: string | null
          doc_number: string | null
          due_date: string | null
          expense_group: string | null
          file_path: string | null
          id: string
          is_return: boolean
          kind: string
          memo: string | null
          owns_expenses: boolean
          part_receipt_id: string | null
          payment_method: string
          photo_paths: string[]
          purchase_date: string
          return_of: string | null
          source: string
          statement_balance: number | null
          supply_amount: number | null
          tax_invoice: boolean
          total_amount: number
          updated_at: string
          vat_amount: number | null
          vat_mode: string | null
          vendor_id: string | null
          vendor_name: string
        }
        ComputedFields: never
        Insert: {
          branch?: string | null
          business_number?: string | null
          card_id?: string | null
          created_at?: string
          created_by?: string | null
          doc_number?: string | null
          due_date?: string | null
          expense_group?: string | null
          file_path?: string | null
          id?: string
          is_return?: boolean
          kind: string
          memo?: string | null
          owns_expenses?: boolean
          part_receipt_id?: string | null
          payment_method?: string
          photo_paths?: string[]
          purchase_date: string
          return_of?: string | null
          source?: string
          statement_balance?: number | null
          supply_amount?: number | null
          tax_invoice?: boolean
          total_amount: number
          updated_at?: string
          vat_amount?: number | null
          vat_mode?: string | null
          vendor_id?: string | null
          vendor_name: string
        }
        Update: {
          branch?: string | null
          business_number?: string | null
          card_id?: string | null
          created_at?: string
          created_by?: string | null
          doc_number?: string | null
          due_date?: string | null
          expense_group?: string | null
          file_path?: string | null
          id?: string
          is_return?: boolean
          kind?: string
          memo?: string | null
          owns_expenses?: boolean
          part_receipt_id?: string | null
          payment_method?: string
          photo_paths?: string[]
          purchase_date?: string
          return_of?: string | null
          source?: string
          statement_balance?: number | null
          supply_amount?: number | null
          tax_invoice?: boolean
          total_amount?: number
          updated_at?: string
          vat_amount?: number | null
          vat_mode?: string | null
          vendor_id?: string | null
          vendor_name?: string
        }
        Relationships: [
          {
            foreignKeyName: "purchases_card_id_fkey"
            columns: ["card_id"]
            isOneToOne: false
            referencedRelation: "company_cards"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "purchases_part_receipt_id_fkey"
            columns: ["part_receipt_id"]
            isOneToOne: false
            referencedRelation: "part_receipts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "purchases_return_of_fkey"
            columns: ["return_of"]
            isOneToOne: false
            referencedRelation: "purchases"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "purchases_vendor_id_fkey"
            columns: ["vendor_id"]
            isOneToOne: false
            referencedRelation: "vendors"
            referencedColumns: ["id"]
          },
        ]
      }
      push_subscriptions: {
        Row: {
          auth: string
          created_at: string
          endpoint: string
          fail_count: number
          id: string
          kind: string
          last_error: string | null
          last_error_at: string | null
          last_success_at: string | null
          p256dh: string
          topics: string[]
          user_agent: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          auth: string
          created_at?: string
          endpoint: string
          fail_count?: number
          id?: string
          kind?: string
          last_error?: string | null
          last_error_at?: string | null
          last_success_at?: string | null
          p256dh: string
          topics?: string[]
          user_agent?: string | null
          user_id: string
        }
        Update: {
          auth?: string
          created_at?: string
          endpoint?: string
          fail_count?: number
          id?: string
          kind?: string
          last_error?: string | null
          last_error_at?: string | null
          last_success_at?: string | null
          p256dh?: string
          topics?: string[]
          user_agent?: string | null
          user_id?: string
        }
        Relationships: []
      }
      quote_items: {
        Row: {
          created_at: string
          discount_rate: number
          id: string
          line_total: number
          product_id: string | null
          product_name: string
          quantity: number
          quote_id: string
          sort_order: number
          spec: string | null
          unit_price: number
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          discount_rate?: number
          id?: string
          line_total?: number
          product_id?: string | null
          product_name: string
          quantity?: number
          quote_id: string
          sort_order?: number
          spec?: string | null
          unit_price?: number
        }
        Update: {
          created_at?: string
          discount_rate?: number
          id?: string
          line_total?: number
          product_id?: string | null
          product_name?: string
          quantity?: number
          quote_id?: string
          sort_order?: number
          spec?: string | null
          unit_price?: number
        }
        Relationships: [
          {
            foreignKeyName: "quote_items_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "quote_products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "quote_items_quote_id_fkey"
            columns: ["quote_id"]
            isOneToOne: false
            referencedRelation: "quotes"
            referencedColumns: ["id"]
          },
        ]
      }
      quote_part_items: {
        Row: {
          created_at: string
          diagram_id: string | null
          diagram_title: string | null
          id: string
          item_type: string
          notes: string | null
          part_code: string | null
          part_name: string
          quantity: number
          quote_id: string
          sort_order: number
          unit_price: number
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          diagram_id?: string | null
          diagram_title?: string | null
          id?: string
          item_type?: string
          notes?: string | null
          part_code?: string | null
          part_name?: string
          quantity?: number
          quote_id: string
          sort_order?: number
          unit_price?: number
        }
        Update: {
          created_at?: string
          diagram_id?: string | null
          diagram_title?: string | null
          id?: string
          item_type?: string
          notes?: string | null
          part_code?: string | null
          part_name?: string
          quantity?: number
          quote_id?: string
          sort_order?: number
          unit_price?: number
        }
        Relationships: [
          {
            foreignKeyName: "quote_part_items_quote_id_fkey"
            columns: ["quote_id"]
            isOneToOne: false
            referencedRelation: "quotes"
            referencedColumns: ["id"]
          },
        ]
      }
      quote_products: {
        Row: {
          brand: string | null
          category: string | null
          created_at: string
          description: string | null
          discontinued: boolean
          highlights: string | null
          id: string
          image_path: string | null
          is_active: boolean
          machine_group: string | null
          name: string
          notes: string | null
          sort_order: number
          spec: string | null
          unit_price: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          brand?: string | null
          category?: string | null
          created_at?: string
          description?: string | null
          discontinued?: boolean
          highlights?: string | null
          id?: string
          image_path?: string | null
          is_active?: boolean
          machine_group?: string | null
          name: string
          notes?: string | null
          sort_order?: number
          spec?: string | null
          unit_price?: number
          updated_at?: string
        }
        Update: {
          brand?: string | null
          category?: string | null
          created_at?: string
          description?: string | null
          discontinued?: boolean
          highlights?: string | null
          id?: string
          image_path?: string | null
          is_active?: boolean
          machine_group?: string | null
          name?: string
          notes?: string | null
          sort_order?: number
          spec?: string | null
          unit_price?: number
          updated_at?: string
        }
        Relationships: []
      }
      quotes: {
        Row: {
          assignee: string | null
          branch: string | null
          company_id: string | null
          created_at: string
          created_by: string | null
          customer_address: string | null
          customer_id: string | null
          customer_name: string | null
          customer_phone: string | null
          customer_ssn: string | null
          discount_total: number
          id: string
          machine_id: string | null
          machine_model: string | null
          memo: string | null
          quote_date: string
          quote_number: string
          quote_type: string
          signature_data: string | null
          subtotal: number
          total_amount: number
          trade_in_amount: number
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          assignee?: string | null
          branch?: string | null
          company_id?: string | null
          created_at?: string
          created_by?: string | null
          customer_address?: string | null
          customer_id?: string | null
          customer_name?: string | null
          customer_phone?: string | null
          customer_ssn?: string | null
          discount_total?: number
          id?: string
          machine_id?: string | null
          machine_model?: string | null
          memo?: string | null
          quote_date?: string
          quote_number: string
          quote_type?: string
          signature_data?: string | null
          subtotal?: number
          total_amount?: number
          trade_in_amount?: number
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          assignee?: string | null
          branch?: string | null
          company_id?: string | null
          created_at?: string
          created_by?: string | null
          customer_address?: string | null
          customer_id?: string | null
          customer_name?: string | null
          customer_phone?: string | null
          customer_ssn?: string | null
          discount_total?: number
          id?: string
          machine_id?: string | null
          machine_model?: string | null
          memo?: string | null
          quote_date?: string
          quote_number?: string
          quote_type?: string
          signature_data?: string | null
          subtotal?: number
          total_amount?: number
          trade_in_amount?: number
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "quotes_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "quotes_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "quotes_machine_id_fkey"
            columns: ["machine_id"]
            isOneToOne: false
            referencedRelation: "machines"
            referencedColumns: ["id"]
          },
        ]
      }
      receivable_promises: {
        Row: {
          amount: number
          created_at: string
          created_by: string | null
          created_by_name: string | null
          customer_id: string
          id: string
          made_on: string
          note: string | null
          promised_on: string
          status: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          amount: number
          created_at?: string
          created_by?: string | null
          created_by_name?: string | null
          customer_id: string
          id?: string
          made_on?: string
          note?: string | null
          promised_on: string
          status?: string
          updated_at?: string
        }
        Update: {
          amount?: number
          created_at?: string
          created_by?: string | null
          created_by_name?: string | null
          customer_id?: string
          id?: string
          made_on?: string
          note?: string | null
          promised_on?: string
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "receivable_promises_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
        ]
      }
      repair_error_codes: {
        Row: {
          action_taken: string | null
          cause: string | null
          created_at: string
          error_code: string
          id: string
          is_resolved: boolean
          machine_id: string | null
          model_name: string | null
          notes: string | null
          occurred_on: string | null
          parts_used: string | null
          photo_paths: string[]
          repair_id: string | null
          resolved_at: string | null
          symptom: string | null
          technician: string | null
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          action_taken?: string | null
          cause?: string | null
          created_at?: string
          error_code: string
          id?: string
          is_resolved?: boolean
          machine_id?: string | null
          model_name?: string | null
          notes?: string | null
          occurred_on?: string | null
          parts_used?: string | null
          photo_paths?: string[]
          repair_id?: string | null
          resolved_at?: string | null
          symptom?: string | null
          technician?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          action_taken?: string | null
          cause?: string | null
          created_at?: string
          error_code?: string
          id?: string
          is_resolved?: boolean
          machine_id?: string | null
          model_name?: string | null
          notes?: string | null
          occurred_on?: string | null
          parts_used?: string | null
          photo_paths?: string[]
          repair_id?: string | null
          resolved_at?: string | null
          symptom?: string | null
          technician?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "repair_error_codes_machine_id_fkey"
            columns: ["machine_id"]
            isOneToOne: false
            referencedRelation: "machines"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "repair_error_codes_repair_id_fkey"
            columns: ["repair_id"]
            isOneToOne: false
            referencedRelation: "repairs"
            referencedColumns: ["id"]
          },
        ]
      }
      repair_history: {
        Row: {
          cost: number | null
          cost_labor: number | null
          cost_parts: number | null
          created_at: string
          customer_id: string | null
          id: string
          machine_id: string
          parts_used: string | null
          repair_content: string
          repair_date: string
          repair_type: string | null
          technician: string | null
        }
        ComputedFields: never
        Insert: {
          cost?: number | null
          cost_labor?: number | null
          cost_parts?: number | null
          created_at?: string
          customer_id?: string | null
          id?: string
          machine_id: string
          parts_used?: string | null
          repair_content: string
          repair_date: string
          repair_type?: string | null
          technician?: string | null
        }
        Update: {
          cost?: number | null
          cost_labor?: number | null
          cost_parts?: number | null
          created_at?: string
          customer_id?: string | null
          id?: string
          machine_id?: string
          parts_used?: string | null
          repair_content?: string
          repair_date?: string
          repair_type?: string | null
          technician?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "repair_history_machine_id_fkey"
            columns: ["machine_id"]
            isOneToOne: false
            referencedRelation: "machines"
            referencedColumns: ["id"]
          },
        ]
      }
      repair_log_parts: {
        Row: {
          created_at: string
          id: string
          part_code: string
          quantity_used: number
          repair_log_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          part_code: string
          quantity_used?: number
          repair_log_id: string
        }
        Update: {
          created_at?: string
          id?: string
          part_code?: string
          quantity_used?: number
          repair_log_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "repair_log_parts_repair_log_id_fkey"
            columns: ["repair_log_id"]
            isOneToOne: false
            referencedRelation: "repair_logs"
            referencedColumns: ["id"]
          },
        ]
      }
      repair_logs: {
        Row: {
          accounting_posted: boolean
          branch: string | null
          created_at: string
          customer_id: string | null
          description: string | null
          id: string
          machine_id: string | null
          mechanic_name: string
          operating_hours: number | null
          repair_date: string | null
        }
        ComputedFields: never
        Insert: {
          accounting_posted?: boolean
          branch?: string | null
          created_at?: string
          customer_id?: string | null
          description?: string | null
          id?: string
          machine_id?: string | null
          mechanic_name: string
          operating_hours?: number | null
          repair_date?: string | null
        }
        Update: {
          accounting_posted?: boolean
          branch?: string | null
          created_at?: string
          customer_id?: string | null
          description?: string | null
          id?: string
          machine_id?: string | null
          mechanic_name?: string
          operating_hours?: number | null
          repair_date?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "repair_logs_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "repair_logs_machine_id_fkey"
            columns: ["machine_id"]
            isOneToOne: false
            referencedRelation: "machines"
            referencedColumns: ["id"]
          },
        ]
      }
      repair_notes: {
        Row: {
          branch: string
          content: string
          created_at: string
          done_at: string | null
          expected_on: string | null
          id: string
          is_done: boolean
          ordered_by: string | null
          ordered_on: string | null
          part_code: string | null
          part_name: string | null
          quantity: number | null
          row_index: number
        }
        ComputedFields: never
        Insert: {
          branch: string
          content: string
          created_at?: string
          done_at?: string | null
          expected_on?: string | null
          id?: string
          is_done?: boolean
          ordered_by?: string | null
          ordered_on?: string | null
          part_code?: string | null
          part_name?: string | null
          quantity?: number | null
          row_index: number
        }
        Update: {
          branch?: string
          content?: string
          created_at?: string
          done_at?: string | null
          expected_on?: string | null
          id?: string
          is_done?: boolean
          ordered_by?: string | null
          ordered_on?: string | null
          part_code?: string | null
          part_name?: string | null
          quantity?: number | null
          row_index?: number
        }
        Relationships: []
      }
      repair_parts: {
        Row: {
          branch: string
          id: string
          is_imported: boolean
          notes: string | null
          part_id: string
          quantity: number
          repair_id: string
          unit_price: number
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          branch?: string
          id?: string
          is_imported?: boolean
          notes?: string | null
          part_id: string
          quantity?: number
          repair_id: string
          unit_price?: number
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          branch?: string
          id?: string
          is_imported?: boolean
          notes?: string | null
          part_id?: string
          quantity?: number
          repair_id?: string
          unit_price?: number
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "repair_parts_part_id_fkey"
            columns: ["part_id"]
            isOneToOne: false
            referencedRelation: "parts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "repair_parts_repair_id_fkey"
            columns: ["repair_id"]
            isOneToOne: false
            referencedRelation: "repairs"
            referencedColumns: ["id"]
          },
        ]
      }
      repair_template_items: {
        Row: {
          id: string
          notes: string | null
          part_id: string
          quantity: number
          template_id: string
        }
        ComputedFields: never
        Insert: {
          id?: string
          notes?: string | null
          part_id: string
          quantity?: number
          template_id: string
        }
        Update: {
          id?: string
          notes?: string | null
          part_id?: string
          quantity?: number
          template_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "repair_template_items_part_id_fkey"
            columns: ["part_id"]
            isOneToOne: false
            referencedRelation: "parts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "repair_template_items_template_id_fkey"
            columns: ["template_id"]
            isOneToOne: false
            referencedRelation: "repair_templates"
            referencedColumns: ["id"]
          },
        ]
      }
      repair_templates: {
        Row: {
          category: string | null
          created_at: string
          description: string | null
          id: string
          machine_types: string[]
          models: string[]
          template_name: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          category?: string | null
          created_at?: string
          description?: string | null
          id?: string
          machine_types?: string[]
          models?: string[]
          template_name: string
          updated_at?: string
        }
        Update: {
          category?: string | null
          created_at?: string
          description?: string | null
          id?: string
          machine_types?: string[]
          models?: string[]
          template_name?: string
          updated_at?: string
        }
        Relationships: []
      }
      repairs: {
        Row: {
          accounting_posted: boolean
          bill_customer_id: string | null
          created_at: string
          free_reason: string | null
          id: string
          is_free_service: boolean
          labor_cost: number | null
          ledger_key: string | null
          machine_id: string
          mj_posted_at: string | null
          mj_posted_by: string | null
          notes: string | null
          operating_hours: number | null
          repair_content: string
          repair_date: string
          search_vec: unknown
          stock_repair: boolean
          technician: string | null
          total_cost: number | null
          updated_at: string
          updated_by: string | null
          waived_amount: number
          yds_posted: boolean
          yds_posted_at: string | null
          yds_posted_by: string | null
        }
        ComputedFields: never
        Insert: {
          accounting_posted?: boolean
          bill_customer_id?: string | null
          created_at?: string
          free_reason?: string | null
          id?: string
          is_free_service?: boolean
          labor_cost?: number | null
          ledger_key?: string | null
          machine_id: string
          mj_posted_at?: string | null
          mj_posted_by?: string | null
          notes?: string | null
          operating_hours?: number | null
          repair_content: string
          repair_date: string
          search_vec?: unknown
          stock_repair?: boolean
          technician?: string | null
          total_cost?: number | null
          updated_at?: string
          updated_by?: string | null
          waived_amount?: number
          yds_posted?: boolean
          yds_posted_at?: string | null
          yds_posted_by?: string | null
        }
        Update: {
          accounting_posted?: boolean
          bill_customer_id?: string | null
          created_at?: string
          free_reason?: string | null
          id?: string
          is_free_service?: boolean
          labor_cost?: number | null
          ledger_key?: string | null
          machine_id?: string
          mj_posted_at?: string | null
          mj_posted_by?: string | null
          notes?: string | null
          operating_hours?: number | null
          repair_content?: string
          repair_date?: string
          search_vec?: unknown
          stock_repair?: boolean
          technician?: string | null
          total_cost?: number | null
          updated_at?: string
          updated_by?: string | null
          waived_amount?: number
          yds_posted?: boolean
          yds_posted_at?: string | null
          yds_posted_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "repairs_bill_customer_id_fkey"
            columns: ["bill_customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "repairs_machine_id_fkey"
            columns: ["machine_id"]
            isOneToOne: false
            referencedRelation: "machines"
            referencedColumns: ["id"]
          },
        ]
      }
      safety_attendees: {
        Row: {
          employee_id: string
          name: string
          session_id: string
          signature: string | null
          signed_at: string | null
          signed_by: string | null
          signed_how: string | null
        }
        ComputedFields: never
        Insert: {
          employee_id: string
          name: string
          session_id: string
          signature?: string | null
          signed_at?: string | null
          signed_by?: string | null
          signed_how?: string | null
        }
        Update: {
          employee_id?: string
          name?: string
          session_id?: string
          signature?: string | null
          signed_at?: string | null
          signed_by?: string | null
          signed_how?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "safety_attendees_employee_id_fkey"
            columns: ["employee_id"]
            isOneToOne: false
            referencedRelation: "employees"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "safety_attendees_session_id_fkey"
            columns: ["session_id"]
            isOneToOne: false
            referencedRelation: "safety_sessions"
            referencedColumns: ["id"]
          },
        ]
      }
      safety_sessions: {
        Row: {
          branch: string | null
          closed_at: string | null
          closed_by_name: string | null
          created_at: string
          created_by: string | null
          created_by_name: string | null
          held_on: string
          id: string
          kind: string
          minutes: number
          points: string | null
          rev: number
          teacher: string | null
          topic: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          branch?: string | null
          closed_at?: string | null
          closed_by_name?: string | null
          created_at?: string
          created_by?: string | null
          created_by_name?: string | null
          held_on: string
          id: string
          kind: string
          minutes: number
          points?: string | null
          rev?: number
          teacher?: string | null
          topic: string
          updated_at?: string
        }
        Update: {
          branch?: string | null
          closed_at?: string | null
          closed_by_name?: string | null
          created_at?: string
          created_by?: string | null
          created_by_name?: string | null
          held_on?: string
          id?: string
          kind?: string
          minutes?: number
          points?: string | null
          rev?: number
          teacher?: string | null
          topic?: string
          updated_at?: string
        }
        Relationships: []
      }
      safety_targets: {
        Row: {
          basis: string
          checked: string
          confirmed_by: string | null
          confirmed_on: string | null
          is_active: boolean
          key: string
          kind: string
          minutes: number | null
          per: string
          sort: number
          source_url: string | null
          title: string
          who: string
        }
        ComputedFields: never
        Insert: {
          basis?: string
          checked?: string
          confirmed_by?: string | null
          confirmed_on?: string | null
          is_active?: boolean
          key: string
          kind: string
          minutes?: number | null
          per: string
          sort?: number
          source_url?: string | null
          title: string
          who: string
        }
        Update: {
          basis?: string
          checked?: string
          confirmed_by?: string | null
          confirmed_on?: string | null
          is_active?: boolean
          key?: string
          kind?: string
          minutes?: number | null
          per?: string
          sort?: number
          source_url?: string | null
          title?: string
          who?: string
        }
        Relationships: []
      }
      save_keys: {
        Row: {
          created_at: string
          hash: string
          key: string
          kind: string
          result: Json | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          hash: string
          key: string
          kind: string
          result?: Json | null
          user_id?: string
        }
        Update: {
          created_at?: string
          hash?: string
          key?: string
          kind?: string
          result?: Json | null
          user_id?: string
        }
        Relationships: []
      }
      service_notes: {
        Row: {
          also: string[]
          body: string
          book: string
          created_at: string
          hidden_at: string | null
          id: string
          kind: string
          models: string[]
          page_label: string | null
          page_no: number | null
          part_codes: string[]
          places: string[]
          sort: number
          source_key: string
          title: string
          updated_at: string
          updated_by_name: string | null
          views: Json | null
        }
        ComputedFields: never
        Insert: {
          also?: string[]
          body?: string
          book: string
          created_at?: string
          hidden_at?: string | null
          id?: string
          kind: string
          models?: string[]
          page_label?: string | null
          page_no?: number | null
          part_codes?: string[]
          places?: string[]
          sort?: number
          source_key: string
          title: string
          updated_at?: string
          updated_by_name?: string | null
          views?: Json | null
        }
        Update: {
          also?: string[]
          body?: string
          book?: string
          created_at?: string
          hidden_at?: string | null
          id?: string
          kind?: string
          models?: string[]
          page_label?: string | null
          page_no?: number | null
          part_codes?: string[]
          places?: string[]
          sort?: number
          source_key?: string
          title?: string
          updated_at?: string
          updated_by_name?: string | null
          views?: Json | null
        }
        Relationships: []
      }
      sheet_assignments: {
        Row: {
          assigned_at: string
          branch: string
          customer_name: string | null
          employee_id: string | null
          employee_name: string
          id: string
          machine_type: string | null
          model: string | null
          row_index: number
          status: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          assigned_at?: string
          branch: string
          customer_name?: string | null
          employee_id?: string | null
          employee_name: string
          id?: string
          machine_type?: string | null
          model?: string | null
          row_index: number
          status?: string
          updated_at?: string
        }
        Update: {
          assigned_at?: string
          branch?: string
          customer_name?: string | null
          employee_id?: string | null
          employee_name?: string
          id?: string
          machine_type?: string | null
          model?: string | null
          row_index?: number
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "sheet_assignments_employee_id_fkey"
            columns: ["employee_id"]
            isOneToOne: false
            referencedRelation: "employees"
            referencedColumns: ["id"]
          },
        ]
      }
      signed_docs: {
        Row: {
          body: string
          branch: string | null
          company: NonNullable<Json>
          company_id: string | null
          content_hash: string | null
          created_at: string
          created_by: string | null
          created_by_name: string | null
          customer_id: string | null
          data: NonNullable<Json>
          doc_no: string | null
          employee_id: string | null
          id: string
          party_name: string
          practice: boolean
          replaces: string | null
          rev: number
          signature: string | null
          signed_at: string | null
          signed_by: string | null
          signed_by_name: string | null
          signed_device: string | null
          signed_how: string | null
          signed_ip: string | null
          signer_name: string | null
          signer_relation: string | null
          status: string
          subject_id: string | null
          subject_type: string | null
          template_id: string
          template_key: string
          title: string
          updated_at: string
          void_reason: string | null
          voided_at: string | null
          voided_by_name: string | null
          _signed_hash: string | null
          _signed_level: string | null
        }
        ComputedFields: "_signed_hash" | "_signed_level"
        Insert: {
          body: string
          branch?: string | null
          company?: NonNullable<Json>
          company_id?: string | null
          content_hash?: string | null
          created_at?: string
          created_by?: string | null
          created_by_name?: string | null
          customer_id?: string | null
          data?: NonNullable<Json>
          doc_no?: string | null
          employee_id?: string | null
          id: string
          party_name: string
          practice?: boolean
          replaces?: string | null
          rev?: number
          signature?: string | null
          signed_at?: string | null
          signed_by?: string | null
          signed_by_name?: string | null
          signed_device?: string | null
          signed_how?: string | null
          signed_ip?: string | null
          signer_name?: string | null
          signer_relation?: string | null
          status?: string
          subject_id?: string | null
          subject_type?: string | null
          template_id: string
          template_key: string
          title: string
          updated_at?: string
          void_reason?: string | null
          voided_at?: string | null
          voided_by_name?: string | null
        }
        Update: {
          body?: string
          branch?: string | null
          company?: NonNullable<Json>
          company_id?: string | null
          content_hash?: string | null
          created_at?: string
          created_by?: string | null
          created_by_name?: string | null
          customer_id?: string | null
          data?: NonNullable<Json>
          doc_no?: string | null
          employee_id?: string | null
          id?: string
          party_name?: string
          practice?: boolean
          replaces?: string | null
          rev?: number
          signature?: string | null
          signed_at?: string | null
          signed_by?: string | null
          signed_by_name?: string | null
          signed_device?: string | null
          signed_how?: string | null
          signed_ip?: string | null
          signer_name?: string | null
          signer_relation?: string | null
          status?: string
          subject_id?: string | null
          subject_type?: string | null
          template_id?: string
          template_key?: string
          title?: string
          updated_at?: string
          void_reason?: string | null
          voided_at?: string | null
          voided_by_name?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "signed_docs_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "signed_docs_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "signed_docs_employee_id_fkey"
            columns: ["employee_id"]
            isOneToOne: false
            referencedRelation: "employees"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "signed_docs_replaces_fkey"
            columns: ["replaces"]
            isOneToOne: false
            referencedRelation: "signed_docs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "signed_docs_template_id_fkey"
            columns: ["template_id"]
            isOneToOne: false
            referencedRelation: "doc_templates"
            referencedColumns: ["id"]
          },
        ]
      }
      staff_live_locations: {
        Row: {
          accuracy: number | null
          employee_id: string
          lat: number | null
          lng: number | null
          name: string
          share_until: string | null
          sharing: boolean
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          accuracy?: number | null
          employee_id: string
          lat?: number | null
          lng?: number | null
          name: string
          share_until?: string | null
          sharing?: boolean
          updated_at?: string
          user_id: string
        }
        Update: {
          accuracy?: number | null
          employee_id?: string
          lat?: number | null
          lng?: number | null
          name?: string
          share_until?: string | null
          sharing?: boolean
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "staff_live_locations_employee_id_fkey"
            columns: ["employee_id"]
            isOneToOne: true
            referencedRelation: "employees"
            referencedColumns: ["id"]
          },
        ]
      }
      stock_count_entries: {
        Row: {
          at: string
          count_id: string
          counted_qty: number
          id: number
          made: boolean
          main_after: string | null
          main_before: string | null
          memo: string | null
          part_code: string
          part_name: string
          ref_cost: number | null
          sales_price: number | null
          save_key: string
          spot: string | null
          sub_after: string | null
          sub_before: string | null
          system_qty: number
          undone_at: string | null
          undone_name: string | null
          user_id: string | null
          user_name: string | null
          _stock_entry: Json | null
        }
        ComputedFields: "_stock_entry"
        Insert: {
          at?: string
          count_id: string
          counted_qty: number
          id?: never
          made?: boolean
          main_after?: string | null
          main_before?: string | null
          memo?: string | null
          part_code: string
          part_name: string
          ref_cost?: number | null
          sales_price?: number | null
          save_key: string
          spot?: string | null
          sub_after?: string | null
          sub_before?: string | null
          system_qty: number
          undone_at?: string | null
          undone_name?: string | null
          user_id?: string | null
          user_name?: string | null
        }
        Update: {
          at?: string
          count_id?: string
          counted_qty?: number
          id?: never
          made?: boolean
          main_after?: string | null
          main_before?: string | null
          memo?: string | null
          part_code?: string
          part_name?: string
          ref_cost?: number | null
          sales_price?: number | null
          save_key?: string
          spot?: string | null
          sub_after?: string | null
          sub_before?: string | null
          system_qty?: number
          undone_at?: string | null
          undone_name?: string | null
          user_id?: string | null
          user_name?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "stock_count_entries_count_id_fkey"
            columns: ["count_id"]
            isOneToOne: false
            referencedRelation: "stock_counts"
            referencedColumns: ["id"]
          },
        ]
      }
      stock_counts: {
        Row: {
          branch: string
          client_key: string | null
          close_note: string | null
          closed_at: string | null
          closed_by_name: string | null
          columns: string[] | null
          created_at: string
          created_by: string | null
          created_by_name: string | null
          ends_on: string
          id: string
          left_columns: Json | null
          left_parts: number | null
          people: NonNullable<Json>
          starts_on: string
          status: string
          title: string
          total_parts: number | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          branch: string
          client_key?: string | null
          close_note?: string | null
          closed_at?: string | null
          closed_by_name?: string | null
          columns?: string[] | null
          created_at?: string
          created_by?: string | null
          created_by_name?: string | null
          ends_on: string
          id?: string
          left_columns?: Json | null
          left_parts?: number | null
          people?: NonNullable<Json>
          starts_on: string
          status?: string
          title: string
          total_parts?: number | null
          updated_at?: string
        }
        Update: {
          branch?: string
          client_key?: string | null
          close_note?: string | null
          closed_at?: string | null
          closed_by_name?: string | null
          columns?: string[] | null
          created_at?: string
          created_by?: string | null
          created_by_name?: string | null
          ends_on?: string
          id?: string
          left_columns?: Json | null
          left_parts?: number | null
          people?: NonNullable<Json>
          starts_on?: string
          status?: string
          title?: string
          total_parts?: number | null
          updated_at?: string
        }
        Relationships: []
      }
      tasks: {
        Row: {
          category: string
          created_at: string
          created_by: string
          description: string | null
          due_date: string | null
          id: string
          priority: string
          related_customer_id: string | null
          related_machine_id: string | null
          status: string
          title: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          category?: string
          created_at?: string
          created_by: string
          description?: string | null
          due_date?: string | null
          id?: string
          priority?: string
          related_customer_id?: string | null
          related_machine_id?: string | null
          status?: string
          title: string
          user_id: string
        }
        Update: {
          category?: string
          created_at?: string
          created_by?: string
          description?: string | null
          due_date?: string | null
          id?: string
          priority?: string
          related_customer_id?: string | null
          related_machine_id?: string | null
          status?: string
          title?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "tasks_related_customer_id_fkey"
            columns: ["related_customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tasks_related_machine_id_fkey"
            columns: ["related_machine_id"]
            isOneToOne: false
            referencedRelation: "machines"
            referencedColumns: ["id"]
          },
        ]
      }
      tax_invoice_items: {
        Row: {
          id: string
          invoice_id: string
          item_date: string | null
          line_no: number
          name: string | null
          note: string | null
          quantity: number | null
          spec: string | null
          supply_amount: number | null
          unit_price: number | null
          vat_amount: number | null
        }
        ComputedFields: never
        Insert: {
          id?: string
          invoice_id: string
          item_date?: string | null
          line_no: number
          name?: string | null
          note?: string | null
          quantity?: number | null
          spec?: string | null
          supply_amount?: number | null
          unit_price?: number | null
          vat_amount?: number | null
        }
        Update: {
          id?: string
          invoice_id?: string
          item_date?: string | null
          line_no?: number
          name?: string | null
          note?: string | null
          quantity?: number | null
          spec?: string | null
          supply_amount?: number | null
          unit_price?: number | null
          vat_amount?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "tax_invoice_items_invoice_id_fkey"
            columns: ["invoice_id"]
            isOneToOne: false
            referencedRelation: "tax_invoices"
            referencedColumns: ["id"]
          },
        ]
      }
      tax_invoice_links: {
        Row: {
          allocated_amount: number
          created_at: string
          created_by: string | null
          created_by_name: string | null
          created_expense: boolean
          flagged_purchase: boolean
          id: string
          invoice_id: string
          target_id: string
          target_type: string
        }
        ComputedFields: never
        Insert: {
          allocated_amount: number
          created_at?: string
          created_by?: string | null
          created_by_name?: string | null
          created_expense?: boolean
          flagged_purchase?: boolean
          id?: string
          invoice_id: string
          target_id: string
          target_type: string
        }
        Update: {
          allocated_amount?: number
          created_at?: string
          created_by?: string | null
          created_by_name?: string | null
          created_expense?: boolean
          flagged_purchase?: boolean
          id?: string
          invoice_id?: string
          target_id?: string
          target_type?: string
        }
        Relationships: [
          {
            foreignKeyName: "tax_invoice_links_invoice_id_fkey"
            columns: ["invoice_id"]
            isOneToOne: false
            referencedRelation: "tax_invoices"
            referencedColumns: ["id"]
          },
        ]
      }
      tax_invoices: {
        Row: {
          company_id: string
          counterparty_biz_no: string | null
          counterparty_ceo: string | null
          counterparty_email: string | null
          counterparty_id_type: string
          counterparty_name: string
          created_at: string
          created_by: string | null
          created_by_name: string | null
          customer_id: string | null
          direction: string
          doc_kind: string
          id: string
          ignore_reason: string | null
          is_modified: boolean
          issue_date: string | null
          nts_confirm_num: string | null
          nts_send_date: string | null
          purpose_type: string | null
          raw_summary: NonNullable<Json>
          reconcile_status: string
          source: string
          supply_amount: number
          tax_type: string
          total_amount: number
          updated_at: string
          vat_amount: number
          vendor_id: string | null
          write_date: string
        }
        ComputedFields: never
        Insert: {
          company_id: string
          counterparty_biz_no?: string | null
          counterparty_ceo?: string | null
          counterparty_email?: string | null
          counterparty_id_type?: string
          counterparty_name: string
          created_at?: string
          created_by?: string | null
          created_by_name?: string | null
          customer_id?: string | null
          direction: string
          doc_kind?: string
          id?: string
          ignore_reason?: string | null
          is_modified?: boolean
          issue_date?: string | null
          nts_confirm_num?: string | null
          nts_send_date?: string | null
          purpose_type?: string | null
          raw_summary?: NonNullable<Json>
          reconcile_status?: string
          source?: string
          supply_amount: number
          tax_type?: string
          total_amount: number
          updated_at?: string
          vat_amount: number
          vendor_id?: string | null
          write_date: string
        }
        Update: {
          company_id?: string
          counterparty_biz_no?: string | null
          counterparty_ceo?: string | null
          counterparty_email?: string | null
          counterparty_id_type?: string
          counterparty_name?: string
          created_at?: string
          created_by?: string | null
          created_by_name?: string | null
          customer_id?: string | null
          direction?: string
          doc_kind?: string
          id?: string
          ignore_reason?: string | null
          is_modified?: boolean
          issue_date?: string | null
          nts_confirm_num?: string | null
          nts_send_date?: string | null
          purpose_type?: string | null
          raw_summary?: NonNullable<Json>
          reconcile_status?: string
          source?: string
          supply_amount?: number
          tax_type?: string
          total_amount?: number
          updated_at?: string
          vat_amount?: number
          vendor_id?: string | null
          write_date?: string
        }
        Relationships: [
          {
            foreignKeyName: "tax_invoices_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tax_invoices_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tax_invoices_vendor_id_fkey"
            columns: ["vendor_id"]
            isOneToOne: false
            referencedRelation: "vendors"
            referencedColumns: ["id"]
          },
        ]
      }
      tax_packages: {
        Row: {
          company_id: string
          id: string
          made_at: string
          made_by_name: string | null
          notes: NonNullable<Json>
          period_from: string
          period_to: string
          sent_by_name: string | null
          sent_how: string | null
          sent_on: string | null
          snap_hash: string
          snapshot: NonNullable<Json>
          totals: NonNullable<Json>
          version: number
        }
        ComputedFields: never
        Insert: {
          company_id: string
          id?: string
          made_at?: string
          made_by_name?: string | null
          notes?: NonNullable<Json>
          period_from: string
          period_to: string
          sent_by_name?: string | null
          sent_how?: string | null
          sent_on?: string | null
          snap_hash: string
          snapshot: NonNullable<Json>
          totals?: NonNullable<Json>
          version: number
        }
        Update: {
          company_id?: string
          id?: string
          made_at?: string
          made_by_name?: string | null
          notes?: NonNullable<Json>
          period_from?: string
          period_to?: string
          sent_by_name?: string | null
          sent_how?: string | null
          sent_on?: string | null
          snap_hash?: string
          snapshot?: NonNullable<Json>
          totals?: NonNullable<Json>
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "tax_packages_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
        ]
      }
      tax_task_payments: {
        Row: {
          amount: number
          created_at: string
          id: string
          task_id: string
          tx_id: string
        }
        ComputedFields: never
        Insert: {
          amount: number
          created_at?: string
          id?: string
          task_id: string
          tx_id: string
        }
        Update: {
          amount?: number
          created_at?: string
          id?: string
          task_id?: string
          tx_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "tax_task_payments_task_id_fkey"
            columns: ["task_id"]
            isOneToOne: false
            referencedRelation: "tax_tasks"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tax_task_payments_tx_id_fkey"
            columns: ["tx_id"]
            isOneToOne: false
            referencedRelation: "bank_transactions"
            referencedColumns: ["id"]
          },
        ]
      }
      tax_tasks: {
        Row: {
          amount: number | null
          company_id: string | null
          done_on: string | null
          due_on: string
          id: string
          memo: string | null
          period_from: string | null
          period_key: string
          period_to: string | null
          rule_key: string
          state: string
          title: string
          updated_at: string
          updated_by_name: string | null
        }
        ComputedFields: never
        Insert: {
          amount?: number | null
          company_id?: string | null
          done_on?: string | null
          due_on: string
          id?: string
          memo?: string | null
          period_from?: string | null
          period_key: string
          period_to?: string | null
          rule_key: string
          state?: string
          title: string
          updated_at?: string
          updated_by_name?: string | null
        }
        Update: {
          amount?: number | null
          company_id?: string | null
          done_on?: string | null
          due_on?: string
          id?: string
          memo?: string | null
          period_from?: string | null
          period_key?: string
          period_to?: string | null
          rule_key?: string
          state?: string
          title?: string
          updated_at?: string
          updated_by_name?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "tax_tasks_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
        ]
      }
      technician_locations: {
        Row: {
          accuracy: number | null
          action: string
          created_at: string
          id: string
          latitude: number
          longitude: number
          technician_name: string
        }
        ComputedFields: never
        Insert: {
          accuracy?: number | null
          action: string
          created_at?: string
          id?: string
          latitude: number
          longitude: number
          technician_name: string
        }
        Update: {
          accuracy?: number | null
          action?: string
          created_at?: string
          id?: string
          latitude?: number
          longitude?: number
          technician_name?: string
        }
        Relationships: []
      }
      used_listings: {
        Row: {
          asking_price: number | null
          created_at: string
          description: string | null
          fuel_card_status: string
          grade: string | null
          highlights: string[]
          horsepower: number | null
          hours: number | null
          id: string
          listed_at: string | null
          machine_id: string
          memo: string | null
          min_price: number | null
          model_year: number | null
          photo_ids: string[]
          prev_owner_customer_id: string | null
          prev_owner_name: string | null
          prev_owner_phone: string | null
          price_negotiable: boolean
          public_id: string
          publish_market: boolean
          region: string | null
          rows_count: number | null
          seller_name: string | null
          seller_phone: string | null
          sold_at: string | null
          status: string
          tire_condition: string | null
          title: string | null
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          asking_price?: number | null
          created_at?: string
          description?: string | null
          fuel_card_status?: string
          grade?: string | null
          highlights?: string[]
          horsepower?: number | null
          hours?: number | null
          id?: string
          listed_at?: string | null
          machine_id: string
          memo?: string | null
          min_price?: number | null
          model_year?: number | null
          photo_ids?: string[]
          prev_owner_customer_id?: string | null
          prev_owner_name?: string | null
          prev_owner_phone?: string | null
          price_negotiable?: boolean
          public_id?: string
          publish_market?: boolean
          region?: string | null
          rows_count?: number | null
          seller_name?: string | null
          seller_phone?: string | null
          sold_at?: string | null
          status?: string
          tire_condition?: string | null
          title?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          asking_price?: number | null
          created_at?: string
          description?: string | null
          fuel_card_status?: string
          grade?: string | null
          highlights?: string[]
          horsepower?: number | null
          hours?: number | null
          id?: string
          listed_at?: string | null
          machine_id?: string
          memo?: string | null
          min_price?: number | null
          model_year?: number | null
          photo_ids?: string[]
          prev_owner_customer_id?: string | null
          prev_owner_name?: string | null
          prev_owner_phone?: string | null
          price_negotiable?: boolean
          public_id?: string
          publish_market?: boolean
          region?: string | null
          rows_count?: number | null
          seller_name?: string | null
          seller_phone?: string | null
          sold_at?: string | null
          status?: string
          tire_condition?: string | null
          title?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "used_listings_machine_id_fkey"
            columns: ["machine_id"]
            isOneToOne: true
            referencedRelation: "machines"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "used_listings_prev_owner_customer_id_fkey"
            columns: ["prev_owner_customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
        ]
      }
      user_roles: {
        Row: {
          id: string
          role: Database["public"]["Enums"]["app_role"]
          updated_at: string
          updated_by: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          id?: string
          role: Database["public"]["Enums"]["app_role"]
          updated_at?: string
          updated_by?: string | null
          user_id: string
        }
        Update: {
          id?: string
          role?: Database["public"]["Enums"]["app_role"]
          updated_at?: string
          updated_by?: string | null
          user_id?: string
        }
        Relationships: []
      }
      vat_diff_reasons: {
        Row: {
          by_name: string | null
          company_id: string
          customer_id: string
          diff: number
          id: string
          period_key: string
          reason: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          by_name?: string | null
          company_id: string
          customer_id: string
          diff: number
          id?: string
          period_key: string
          reason: string
          updated_at?: string
        }
        Update: {
          by_name?: string | null
          company_id?: string
          customer_id?: string
          diff?: number
          id?: string
          period_key?: string
          reason?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "vat_diff_reasons_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
        ]
      }
      vehicle_inspection_alerts: {
        Row: {
          delivered: number | null
          devices: number | null
          due: string
          error: string | null
          recipients: number
          sent_at: string
          stage: string
          vehicle_id: string
        }
        ComputedFields: never
        Insert: {
          delivered?: number | null
          devices?: number | null
          due: string
          error?: string | null
          recipients?: number
          sent_at?: string
          stage: string
          vehicle_id: string
        }
        Update: {
          delivered?: number | null
          devices?: number | null
          due?: string
          error?: string | null
          recipients?: number
          sent_at?: string
          stage?: string
          vehicle_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "vehicle_inspection_alerts_vehicle_id_fkey"
            columns: ["vehicle_id"]
            isOneToOne: false
            referencedRelation: "assets_vehicles"
            referencedColumns: ["id"]
          },
        ]
      }
      vendor_bank_accounts: {
        Row: {
          account_holder: string
          account_number_masked: string | null
          bank_name: string | null
          created_at: string
          created_by: string | null
          id: string
          vendor_id: string
        }
        ComputedFields: never
        Insert: {
          account_holder: string
          account_number_masked?: string | null
          bank_name?: string | null
          created_at?: string
          created_by?: string | null
          id?: string
          vendor_id: string
        }
        Update: {
          account_holder?: string
          account_number_masked?: string | null
          bank_name?: string | null
          created_at?: string
          created_by?: string | null
          id?: string
          vendor_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "vendor_bank_accounts_vendor_id_fkey"
            columns: ["vendor_id"]
            isOneToOne: false
            referencedRelation: "vendors"
            referencedColumns: ["id"]
          },
        ]
      }
      vendor_items: {
        Row: {
          created_at: string
          id: string
          notes: string | null
          part_code: string | null
          part_name: string
          purchase_price: number
          sales_price: number | null
          unit: string | null
          updated_at: string
          updated_by: string | null
          vendor_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          notes?: string | null
          part_code?: string | null
          part_name: string
          purchase_price?: number
          sales_price?: number | null
          unit?: string | null
          updated_at?: string
          updated_by?: string | null
          vendor_id: string
        }
        Update: {
          created_at?: string
          id?: string
          notes?: string | null
          part_code?: string | null
          part_name?: string
          purchase_price?: number
          sales_price?: number | null
          unit?: string | null
          updated_at?: string
          updated_by?: string | null
          vendor_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "vendor_items_vendor_id_fkey"
            columns: ["vendor_id"]
            isOneToOne: false
            referencedRelation: "vendors"
            referencedColumns: ["id"]
          },
        ]
      }
      vendor_payments: {
        Row: {
          amount: number
          bank_account: string | null
          bank_account_id: string | null
          bank_transaction_id: string | null
          created_at: string
          created_by: string | null
          id: string
          method: string | null
          notes: string | null
          paid_date: string
          photo_paths: string[]
          vendor_id: string
        }
        ComputedFields: never
        Insert: {
          amount: number
          bank_account?: string | null
          bank_account_id?: string | null
          bank_transaction_id?: string | null
          created_at?: string
          created_by?: string | null
          id?: string
          method?: string | null
          notes?: string | null
          paid_date: string
          photo_paths?: string[]
          vendor_id: string
        }
        Update: {
          amount?: number
          bank_account?: string | null
          bank_account_id?: string | null
          bank_transaction_id?: string | null
          created_at?: string
          created_by?: string | null
          id?: string
          method?: string | null
          notes?: string | null
          paid_date?: string
          photo_paths?: string[]
          vendor_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "vendor_payments_bank_account_id_fkey"
            columns: ["bank_account_id"]
            isOneToOne: false
            referencedRelation: "bank_accounts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "vendor_payments_bank_transaction_id_fkey"
            columns: ["bank_transaction_id"]
            isOneToOne: false
            referencedRelation: "bank_transactions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "vendor_payments_vendor_id_fkey"
            columns: ["vendor_id"]
            isOneToOne: false
            referencedRelation: "vendors"
            referencedColumns: ["id"]
          },
        ]
      }
      vendor_purchases: {
        Row: {
          branch: string
          created_at: string
          id: string
          notes: string | null
          part_code: string | null
          part_name: string
          purchase_date: string
          purchase_price: number
          quantity: number
          sales_price: number | null
          updated_at: string
          updated_by: string | null
          vendor_id: string
        }
        ComputedFields: never
        Insert: {
          branch?: string
          created_at?: string
          id?: string
          notes?: string | null
          part_code?: string | null
          part_name: string
          purchase_date?: string
          purchase_price?: number
          quantity?: number
          sales_price?: number | null
          updated_at?: string
          updated_by?: string | null
          vendor_id: string
        }
        Update: {
          branch?: string
          created_at?: string
          id?: string
          notes?: string | null
          part_code?: string | null
          part_name?: string
          purchase_date?: string
          purchase_price?: number
          quantity?: number
          sales_price?: number | null
          updated_at?: string
          updated_by?: string | null
          vendor_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "vendor_purchases_vendor_id_fkey"
            columns: ["vendor_id"]
            isOneToOne: false
            referencedRelation: "vendors"
            referencedColumns: ["id"]
          },
        ]
      }
      vendors: {
        Row: {
          business_number: string | null
          created_at: string
          id: string
          items: string | null
          name: string
          notes: string | null
          opening_balance: number
          opening_date: string | null
          phone: string | null
          representative: string | null
        }
        ComputedFields: never
        Insert: {
          business_number?: string | null
          created_at?: string
          id?: string
          items?: string | null
          name: string
          notes?: string | null
          opening_balance?: number
          opening_date?: string | null
          phone?: string | null
          representative?: string | null
        }
        Update: {
          business_number?: string | null
          created_at?: string
          id?: string
          items?: string | null
          name?: string
          notes?: string | null
          opening_balance?: number
          opening_date?: string | null
          phone?: string | null
          representative?: string | null
        }
        Relationships: []
      }
      visit_repair_rows: {
        Row: {
          address: string | null
          cost: number | null
          created_at: string
          customer_name: string | null
          id: string
          is_completed: boolean
          machine: string | null
          model: string | null
          notes: string | null
          parts_used: string | null
          phone: string | null
          priority: string
          requirements: string | null
          row_index: number
          serial_number: string | null
          status_label: string | null
          technician: string | null
          updated_at: string
          updated_by: string | null
          visit_date: string | null
          writer: string | null
        }
        ComputedFields: never
        Insert: {
          address?: string | null
          cost?: number | null
          created_at?: string
          customer_name?: string | null
          id?: string
          is_completed?: boolean
          machine?: string | null
          model?: string | null
          notes?: string | null
          parts_used?: string | null
          phone?: string | null
          priority?: string
          requirements?: string | null
          row_index: number
          serial_number?: string | null
          status_label?: string | null
          technician?: string | null
          updated_at?: string
          updated_by?: string | null
          visit_date?: string | null
          writer?: string | null
        }
        Update: {
          address?: string | null
          cost?: number | null
          created_at?: string
          customer_name?: string | null
          id?: string
          is_completed?: boolean
          machine?: string | null
          model?: string | null
          notes?: string | null
          parts_used?: string | null
          phone?: string | null
          priority?: string
          requirements?: string | null
          row_index?: number
          serial_number?: string | null
          status_label?: string | null
          technician?: string | null
          updated_at?: string
          updated_by?: string | null
          visit_date?: string | null
          writer?: string | null
        }
        Relationships: []
      }
      work_closings: {
        Row: {
          confirmed_at: string | null
          confirmed_by_name: string | null
          engine_version: string
          id: string
          pay_month: string
          period_from: string
          period_to: string
          rev: number
          rules: NonNullable<Json>
          status: string
        }
        ComputedFields: never
        Insert: {
          confirmed_at?: string | null
          confirmed_by_name?: string | null
          engine_version: string
          id?: string
          pay_month: string
          period_from: string
          period_to: string
          rev?: number
          rules: NonNullable<Json>
          status?: string
        }
        Update: {
          confirmed_at?: string | null
          confirmed_by_name?: string | null
          engine_version?: string
          id?: string
          pay_month?: string
          period_from?: string
          period_to?: string
          rev?: number
          rules?: NonNullable<Json>
          status?: string
        }
        Relationships: []
      }
      work_day_answers: {
        Row: {
          answered_at: string
          answered_by_name: string | null
          employee_id: string
          in_min: number | null
          kind: string
          leave_id: string | null
          lunch: boolean
          note: string | null
          out_min: number | null
          prev_fix: Json | null
          work_date: string
        }
        ComputedFields: never
        Insert: {
          answered_at?: string
          answered_by_name?: string | null
          employee_id: string
          in_min?: number | null
          kind: string
          leave_id?: string | null
          lunch?: boolean
          note?: string | null
          out_min?: number | null
          prev_fix?: Json | null
          work_date: string
        }
        Update: {
          answered_at?: string
          answered_by_name?: string | null
          employee_id?: string
          in_min?: number | null
          kind?: string
          leave_id?: string | null
          lunch?: boolean
          note?: string | null
          out_min?: number | null
          prev_fix?: Json | null
          work_date?: string
        }
        Relationships: [
          {
            foreignKeyName: "work_day_answers_employee_id_fkey"
            columns: ["employee_id"]
            isOneToOne: false
            referencedRelation: "employees"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "work_day_answers_leave_id_fkey"
            columns: ["leave_id"]
            isOneToOne: false
            referencedRelation: "leave_requests"
            referencedColumns: ["id"]
          },
        ]
      }
      work_day_reports: {
        Row: {
          answer_note: string | null
          answered_at: string | null
          answered_by_name: string | null
          created_at: string
          employee_id: string
          id: string
          in_min: number | null
          message: string
          out_min: number | null
          status: string
          work_date: string
        }
        ComputedFields: never
        Insert: {
          answer_note?: string | null
          answered_at?: string | null
          answered_by_name?: string | null
          created_at?: string
          employee_id: string
          id?: string
          in_min?: number | null
          message: string
          out_min?: number | null
          status?: string
          work_date: string
        }
        Update: {
          answer_note?: string | null
          answered_at?: string | null
          answered_by_name?: string | null
          created_at?: string
          employee_id?: string
          id?: string
          in_min?: number | null
          message?: string
          out_min?: number | null
          status?: string
          work_date?: string
        }
        Relationships: [
          {
            foreignKeyName: "work_day_reports_employee_id_fkey"
            columns: ["employee_id"]
            isOneToOne: false
            referencedRelation: "employees"
            referencedColumns: ["id"]
          },
        ]
      }
      work_day_results: {
        Row: {
          absent_min: number
          closing_id: string
          day_kind: string
          employee_id: string
          extra_min: number
          hol_min: number
          hol_over_min: number
          in_min: number | null
          leave_kind: string | null
          night_min: number
          note: string | null
          off_ot_min: number
          ot_min: number
          out_min: number | null
          paid_off_min: number
          real_min: number
          short_min: number
          source: string
          week_ot_min: number
          work_date: string
        }
        ComputedFields: never
        Insert: {
          absent_min?: number
          closing_id: string
          day_kind: string
          employee_id: string
          extra_min?: number
          hol_min?: number
          hol_over_min?: number
          in_min?: number | null
          leave_kind?: string | null
          night_min?: number
          note?: string | null
          off_ot_min?: number
          ot_min?: number
          out_min?: number | null
          paid_off_min?: number
          real_min?: number
          short_min?: number
          source: string
          week_ot_min?: number
          work_date: string
        }
        Update: {
          absent_min?: number
          closing_id?: string
          day_kind?: string
          employee_id?: string
          extra_min?: number
          hol_min?: number
          hol_over_min?: number
          in_min?: number | null
          leave_kind?: string | null
          night_min?: number
          note?: string | null
          off_ot_min?: number
          ot_min?: number
          out_min?: number | null
          paid_off_min?: number
          real_min?: number
          short_min?: number
          source?: string
          week_ot_min?: number
          work_date?: string
        }
        Relationships: [
          {
            foreignKeyName: "work_day_results_closing_id_fkey"
            columns: ["closing_id"]
            isOneToOne: false
            referencedRelation: "work_closings"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "work_day_results_employee_id_fkey"
            columns: ["employee_id"]
            isOneToOne: false
            referencedRelation: "employees"
            referencedColumns: ["id"]
          },
        ]
      }
      work_log: {
        Row: {
          action: string
          actor: string | null
          actor_name: string | null
          at: string
          id: number
          note: string | null
          pay_month: string | null
        }
        ComputedFields: never
        Insert: {
          action: string
          actor?: string | null
          actor_name?: string | null
          at?: string
          id?: never
          note?: string | null
          pay_month?: string | null
        }
        Update: {
          action?: string
          actor?: string | null
          actor_name?: string | null
          at?: string
          id?: never
          note?: string | null
          pay_month?: string | null
        }
        Relationships: []
      }
      work_people: {
        Row: {
          absent_min: number
          closing_id: string
          employee_id: string
          extra_min: number
          hol_min: number
          hol_over_min: number
          legacy_ot_min: number
          night_min: number
          ot_min: number
          over52_weeks: number
          paid_off_min: number
          real_min: number
          short_min: number
          source_hash: string
          work_days: number
        }
        ComputedFields: never
        Insert: {
          absent_min?: number
          closing_id: string
          employee_id: string
          extra_min?: number
          hol_min?: number
          hol_over_min?: number
          legacy_ot_min?: number
          night_min?: number
          ot_min?: number
          over52_weeks?: number
          paid_off_min?: number
          real_min?: number
          short_min?: number
          source_hash: string
          work_days?: number
        }
        Update: {
          absent_min?: number
          closing_id?: string
          employee_id?: string
          extra_min?: number
          hol_min?: number
          hol_over_min?: number
          legacy_ot_min?: number
          night_min?: number
          ot_min?: number
          over52_weeks?: number
          paid_off_min?: number
          real_min?: number
          short_min?: number
          source_hash?: string
          work_days?: number
        }
        Relationships: [
          {
            foreignKeyName: "work_people_closing_id_fkey"
            columns: ["closing_id"]
            isOneToOne: false
            referencedRelation: "work_closings"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "work_people_employee_id_fkey"
            columns: ["employee_id"]
            isOneToOne: false
            referencedRelation: "employees"
            referencedColumns: ["id"]
          },
        ]
      }
      work_rules: {
        Row: {
          count_early: boolean
          dawn_min: number
          deduct_late: boolean
          end_min: number
          id: string
          lunch_from: number
          lunch_to: number
          monthly_hours: number
          note: string | null
          off_all_ot: boolean
          off_dow: number
          off_kind: string
          period_kind: string
          rest2_from: number | null
          rest2_to: number | null
          start_min: number
          unchecked: string[]
          unpaid_leaves: string[]
          updated_at: string
          updated_by_name: string | null
          valid_from: string
        }
        ComputedFields: never
        Insert: {
          count_early?: boolean
          dawn_min?: number
          deduct_late?: boolean
          end_min?: number
          id?: string
          lunch_from?: number
          lunch_to?: number
          monthly_hours?: number
          note?: string | null
          off_all_ot?: boolean
          off_dow?: number
          off_kind?: string
          period_kind?: string
          rest2_from?: number | null
          rest2_to?: number | null
          start_min?: number
          unchecked?: string[]
          unpaid_leaves?: string[]
          updated_at?: string
          updated_by_name?: string | null
          valid_from: string
        }
        Update: {
          count_early?: boolean
          dawn_min?: number
          deduct_late?: boolean
          end_min?: number
          id?: string
          lunch_from?: number
          lunch_to?: number
          monthly_hours?: number
          note?: string | null
          off_all_ot?: boolean
          off_dow?: number
          off_kind?: string
          period_kind?: string
          rest2_from?: number | null
          rest2_to?: number | null
          start_min?: number
          unchecked?: string[]
          unpaid_leaves?: string[]
          updated_at?: string
          updated_by_name?: string | null
          valid_from?: string
        }
        Relationships: []
      }
      work_skips: {
        Row: {
          employee_id: string
          reason: string
          set_at: string
          set_by_name: string | null
        }
        ComputedFields: never
        Insert: {
          employee_id: string
          reason: string
          set_at?: string
          set_by_name?: string | null
        }
        Update: {
          employee_id?: string
          reason?: string
          set_at?: string
          set_by_name?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "work_skips_employee_id_fkey"
            columns: ["employee_id"]
            isOneToOne: true
            referencedRelation: "employees"
            referencedColumns: ["id"]
          },
        ]
      }
      yanmar_bill_payments: {
        Row: {
          amount: number
          bill_id: string
          created_at: string
          fee: number
          id: string
          line_no: number
          method: string
          months: number | null
          paid_label: string | null
          paid_on: string | null
          rate: number | null
          statement_id: string | null
        }
        ComputedFields: never
        Insert: {
          amount: number
          bill_id: string
          created_at?: string
          fee?: number
          id?: string
          line_no?: number
          method: string
          months?: number | null
          paid_label?: string | null
          paid_on?: string | null
          rate?: number | null
          statement_id?: string | null
        }
        Update: {
          amount?: number
          bill_id?: string
          created_at?: string
          fee?: number
          id?: string
          line_no?: number
          method?: string
          months?: number | null
          paid_label?: string | null
          paid_on?: string | null
          rate?: number | null
          statement_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "yanmar_bill_payments_bill_id_fkey"
            columns: ["bill_id"]
            isOneToOne: false
            referencedRelation: "yanmar_bills"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "yanmar_bill_payments_statement_id_fkey"
            columns: ["statement_id"]
            isOneToOne: false
            referencedRelation: "yanmar_early_statements"
            referencedColumns: ["id"]
          },
        ]
      }
      yanmar_bills: {
        Row: {
          amount: number
          bank_transaction_id: string | null
          bill_no: string | null
          bill_type: string | null
          branch: string
          created_at: string
          created_by: string | null
          due_on: string | null
          early_limit_on: string | null
          id: string
          issued_on: string | null
          items: string | null
          nominal_due_on: string | null
          note: string | null
          parent_bill_id: string | null
          sale_month: string | null
          settled_note: string | null
          settled_on: string | null
          statement_id: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          amount: number
          bank_transaction_id?: string | null
          bill_no?: string | null
          bill_type?: string | null
          branch: string
          created_at?: string
          created_by?: string | null
          due_on?: string | null
          early_limit_on?: string | null
          id?: string
          issued_on?: string | null
          items?: string | null
          nominal_due_on?: string | null
          note?: string | null
          parent_bill_id?: string | null
          sale_month?: string | null
          settled_note?: string | null
          settled_on?: string | null
          statement_id?: string | null
          updated_at?: string
        }
        Update: {
          amount?: number
          bank_transaction_id?: string | null
          bill_no?: string | null
          bill_type?: string | null
          branch?: string
          created_at?: string
          created_by?: string | null
          due_on?: string | null
          early_limit_on?: string | null
          id?: string
          issued_on?: string | null
          items?: string | null
          nominal_due_on?: string | null
          note?: string | null
          parent_bill_id?: string | null
          sale_month?: string | null
          settled_note?: string | null
          settled_on?: string | null
          statement_id?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "yanmar_bills_bank_transaction_id_fkey"
            columns: ["bank_transaction_id"]
            isOneToOne: false
            referencedRelation: "bank_transactions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "yanmar_bills_parent_bill_id_fkey"
            columns: ["parent_bill_id"]
            isOneToOne: false
            referencedRelation: "yanmar_bills"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "yanmar_bills_statement_id_fkey"
            columns: ["statement_id"]
            isOneToOne: false
            referencedRelation: "yanmar_early_statements"
            referencedColumns: ["id"]
          },
        ]
      }
      yanmar_early_statements: {
        Row: {
          branch: string
          created_at: string
          created_by: string | null
          fee_total: number
          id: string
          note: string | null
          source_file: string | null
          statement_month: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          branch: string
          created_at?: string
          created_by?: string | null
          fee_total?: number
          id?: string
          note?: string | null
          source_file?: string | null
          statement_month: string
          updated_at?: string
        }
        Update: {
          branch?: string
          created_at?: string
          created_by?: string | null
          fee_total?: number
          id?: string
          note?: string | null
          source_file?: string | null
          statement_month?: string
          updated_at?: string
        }
        Relationships: []
      }
      yanmar_settlement_lines: {
        Row: {
          cash_fee: number
          deduct_bill: number
          deduct_cash: number
          due_bill: number | null
          due_bill_on: string | null
          due_cash: number | null
          extra: NonNullable<Json>
          id: string
          incentives: NonNullable<Json>
          kind: string
          label: string
          line_no: number
          note: string | null
          qty: number | null
          settlement_id: string
          supply: number
          unit_price: number | null
          vat_incl: number
        }
        ComputedFields: never
        Insert: {
          cash_fee?: number
          deduct_bill?: number
          deduct_cash?: number
          due_bill?: number | null
          due_bill_on?: string | null
          due_cash?: number | null
          extra?: NonNullable<Json>
          id?: string
          incentives?: NonNullable<Json>
          kind: string
          label: string
          line_no: number
          note?: string | null
          qty?: number | null
          settlement_id: string
          supply?: number
          unit_price?: number | null
          vat_incl?: number
        }
        Update: {
          cash_fee?: number
          deduct_bill?: number
          deduct_cash?: number
          due_bill?: number | null
          due_bill_on?: string | null
          due_cash?: number | null
          extra?: NonNullable<Json>
          id?: string
          incentives?: NonNullable<Json>
          kind?: string
          label?: string
          line_no?: number
          note?: string | null
          qty?: number | null
          settlement_id?: string
          supply?: number
          unit_price?: number | null
          vat_incl?: number
        }
        Relationships: [
          {
            foreignKeyName: "yanmar_settlement_lines_settlement_id_fkey"
            columns: ["settlement_id"]
            isOneToOne: false
            referencedRelation: "yanmar_settlements"
            referencedColumns: ["id"]
          },
        ]
      }
      yanmar_settlement_units: {
        Row: {
          id: string
          item_set: boolean
          line_id: string
          linked_at: string
          linked_by: string | null
          machine_id: string
          prev_basis: string | null
          prev_item_amount: number | null
          prev_item_basis: string | null
          prev_item_unit: number | null
          prev_price: number | null
          price_set: boolean
          purchase_item_id: string | null
          unit_supply: number
          unit_total: number
        }
        ComputedFields: never
        Insert: {
          id?: string
          item_set?: boolean
          line_id: string
          linked_at?: string
          linked_by?: string | null
          machine_id: string
          prev_basis?: string | null
          prev_item_amount?: number | null
          prev_item_basis?: string | null
          prev_item_unit?: number | null
          prev_price?: number | null
          price_set?: boolean
          purchase_item_id?: string | null
          unit_supply: number
          unit_total: number
        }
        Update: {
          id?: string
          item_set?: boolean
          line_id?: string
          linked_at?: string
          linked_by?: string | null
          machine_id?: string
          prev_basis?: string | null
          prev_item_amount?: number | null
          prev_item_basis?: string | null
          prev_item_unit?: number | null
          prev_price?: number | null
          price_set?: boolean
          purchase_item_id?: string | null
          unit_supply?: number
          unit_total?: number
        }
        Relationships: [
          {
            foreignKeyName: "yanmar_settlement_units_line_id_fkey"
            columns: ["line_id"]
            isOneToOne: false
            referencedRelation: "yanmar_settlement_lines"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "yanmar_settlement_units_machine_id_fkey"
            columns: ["machine_id"]
            isOneToOne: true
            referencedRelation: "machines"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "yanmar_settlement_units_purchase_item_id_fkey"
            columns: ["purchase_item_id"]
            isOneToOne: true
            referencedRelation: "purchase_items"
            referencedColumns: ["id"]
          },
        ]
      }
      yanmar_settlements: {
        Row: {
          adjustments: NonNullable<Json>
          bill_cash_fee: number
          branch: string
          carry_over: number
          cash_due_on: string | null
          created_at: string
          created_by: string | null
          e_bill_issue_on: string | null
          file_path: string | null
          id: string
          note: string | null
          rev: number
          settle_month: string
          source: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          adjustments?: NonNullable<Json>
          bill_cash_fee?: number
          branch: string
          carry_over?: number
          cash_due_on?: string | null
          created_at?: string
          created_by?: string | null
          e_bill_issue_on?: string | null
          file_path?: string | null
          id?: string
          note?: string | null
          rev?: number
          settle_month: string
          source?: string
          updated_at?: string
        }
        Update: {
          adjustments?: NonNullable<Json>
          bill_cash_fee?: number
          branch?: string
          carry_over?: number
          cash_due_on?: string | null
          created_at?: string
          created_by?: string | null
          e_bill_issue_on?: string | null
          file_path?: string | null
          id?: string
          note?: string | null
          rev?: number
          settle_month?: string
          source?: string
          updated_at?: string
        }
        Relationships: []
      }
      yanmar_stock_file_lines: {
        Row: {
          file_id: string
          main: string | null
          n: number
          name: string
          name_en: string | null
          part_code: string
          quantity: number
          sales_price: number
          sub: string | null
        }
        ComputedFields: never
        Insert: {
          file_id: string
          main?: string | null
          n: number
          name: string
          name_en?: string | null
          part_code: string
          quantity: number
          sales_price: number
          sub?: string | null
        }
        Update: {
          file_id?: string
          main?: string | null
          n?: number
          name?: string
          name_en?: string | null
          part_code?: string
          quantity?: number
          sales_price?: number
          sub?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "yanmar_stock_file_lines_file_id_fkey"
            columns: ["file_id"]
            isOneToOne: false
            referencedRelation: "yanmar_stock_files"
            referencedColumns: ["id"]
          },
        ]
      }
      yanmar_stock_files: {
        Row: {
          branch: string
          client_key: string
          columns: string[]
          count_id: string
          created_at: string
          created_by: string | null
          created_by_name: string | null
          id: string
          label: string
          made_on: string
          only_fixed: boolean
          row_count: number
          uploaded_at: string | null
          uploaded_by_name: string | null
          warehouse: string
          with_left: boolean
        }
        ComputedFields: never
        Insert: {
          branch: string
          client_key: string
          columns: string[]
          count_id: string
          created_at?: string
          created_by?: string | null
          created_by_name?: string | null
          id?: string
          label: string
          made_on: string
          only_fixed?: boolean
          row_count: number
          uploaded_at?: string | null
          uploaded_by_name?: string | null
          warehouse: string
          with_left?: boolean
        }
        Update: {
          branch?: string
          client_key?: string
          columns?: string[]
          count_id?: string
          created_at?: string
          created_by?: string | null
          created_by_name?: string | null
          id?: string
          label?: string
          made_on?: string
          only_fixed?: boolean
          row_count?: number
          uploaded_at?: string | null
          uploaded_by_name?: string | null
          warehouse?: string
          with_left?: boolean
        }
        Relationships: [
          {
            foreignKeyName: "yanmar_stock_files_count_id_fkey"
            columns: ["count_id"]
            isOneToOne: false
            referencedRelation: "stock_counts"
            referencedColumns: ["id"]
          },
        ]
      }
      yanmar_supply_prices: {
        Row: {
          created_at: string
          effective_date: string
          part_code: string
          part_name: string | null
          supply_price: number
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          effective_date: string
          part_code: string
          part_name?: string | null
          supply_price: number
        }
        Update: {
          created_at?: string
          effective_date?: string
          part_code?: string
          part_name?: string | null
          supply_price?: number
        }
        Relationships: []
      }
      yanmar_warehouse_codes: {
        Row: {
          branch: string
          code: string
          updated_at: string
          updated_by_name: string | null
        }
        ComputedFields: never
        Insert: {
          branch: string
          code: string
          updated_at?: string
          updated_by_name?: string | null
        }
        Update: {
          branch?: string
          code?: string
          updated_at?: string
          updated_by_name?: string | null
        }
        Relationships: []
      }
      zero_rate_rules: {
        Row: {
          basis: string | null
          confirmed_by_name: string | null
          id: string
          item_class: string
          updated_at: string
          valid_from: string
          zero_ok: boolean
        }
        ComputedFields: never
        Insert: {
          basis?: string | null
          confirmed_by_name?: string | null
          id?: string
          item_class: string
          updated_at?: string
          valid_from?: string
          zero_ok: boolean
        }
        Update: {
          basis?: string | null
          confirmed_by_name?: string | null
          id?: string
          item_class?: string
          updated_at?: string
          valid_from?: string
          zero_ok?: boolean
        }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      _accounting_close_preview_core: {
        Args: { p_through: string }
        Returns: Json
      }
      _actor_name: { Args: { p_uid: string }; Returns: string }
      _advance_insert: { Args: { p: Json; p_force: boolean }; Returns: string }
      _advance_left: { Args: { p_id: string }; Returns: number }
      _advance_refund: {
        Args: {
          p_advance: string
          p_amount: number
          p_force: boolean
          p_method: string
          p_note: string
          p_on: string
          p_tx: string
        }
        Returns: string
      }
      _ai_feature_daily_ok: { Args: { p: Json }; Returns: boolean }
      _ai_feature_used: {
        Args: { p_feature: string; p_user: string }
        Returns: number
      }
      _ask_area: { Args: { p: string }; Returns: string }
      _ask_clean: { Args: { p: string; p_max?: number }; Returns: string }
      _ask_denied: { Args: { p_need?: string[] }; Returns: Json }
      _ask_machine_state: {
        Args: { p_status: string; p_type: string }
        Returns: string
      }
      _ask_no_repairs: { Args: Record<PropertyKey, never>; Returns: Json }
      _ask_phone: { Args: { p: string }; Returns: string }
      _ask_stage: {
        Args: {
          p_done: string
          p_entry: string
          p_label: string
          p_out: string
          p_start: string
        }
        Returns: string
      }
      _ask_words: { Args: { p: string }; Returns: string[] }
      _attach_purchase_photos: {
        Args: { p_machine?: string; p_paths: string[]; p_purchase: string }
        Returns: number
      }
      _bank_account_label: { Args: { p_account: string }; Returns: string }
      _bank_close_outflow: {
        Args: { p_card?: string; p_note: string; p_tx: string; p_type: string }
        Returns: undefined
      }
      _bank_find_account: { Args: { p_hint: string }; Returns: string }
      _bank_fingerprint: {
        Args: {
          p_account: string
          p_amount: number
          p_at: string
          p_balance: number
          p_dir: string
          p_name: string
          p_seq: number
          p_timed: boolean
        }
        Returns: string
      }
      _bank_hide_digits: { Args: { p: string }; Returns: string }
      _bank_ingest_row: {
        Args: { p_account: string; p_run: string; p_source: string; r: Json }
        Returns: Json
      }
      _bank_is_cross: {
        Args: { p_account: string; p_id: string; p_kind: string }
        Returns: boolean
      }
      _bank_is_excluded: { Args: { p_hint: string }; Returns: boolean }
      _bank_learn_alias: {
        Args: {
          p_customer: string
          p_name: string
          p_step: number
          p_vendor: string
        }
        Returns: undefined
      }
      _bank_mask: { Args: { p_digits: string }; Returns: string }
      _bank_mask_match: { Args: { p_a: string; p_b: string }; Returns: boolean }
      _bank_mask_text: { Args: { p: string }; Returns: string }
      _bank_near: {
        Args: { p_amount: number; p_norm: string; p_on: string }
        Returns: Json
      }
      _bank_norm_name: { Args: { p: string }; Returns: string }
      _bank_open_check: { Args: { p_date: string }; Returns: undefined }
      _bank_out_row: {
        Args: {
          _force: boolean
          _group: string
          _note: string
          _r: Json
          _t: Omit<
            Database["public"]["Tables"]["bank_transactions"]["Row"],
            Database["public"]["Tables"]["bank_transactions"]["ComputedFields"]
          >
        }
        Returns: number
      }
      _bank_party_companies: {
        Args: { p_id: string; p_kind: string }
        Returns: string[]
      }
      _bank_party_norm: {
        Args: { p_counterparty: string; p_description: string; p_memo: string }
        Returns: string
      }
      _bank_pre_note: { Args: Record<PropertyKey, never>; Returns: string }
      _bank_sees_payroll: { Args: Record<PropertyKey, never>; Returns: boolean }
      _bank_sync_deposit: { Args: { p_deposit: string }; Returns: undefined }
      _bank_take_outflow: {
        Args: { p_tx: string }
        Returns: {
          amount: number
          balance_after: number | null
          bank_account_id: string
          card_id: string | null
          counterparty: string | null
          created_at: string
          cross_company: boolean
          decided_at: string | null
          decided_by: string | null
          decided_by_name: string | null
          description: string | null
          direction: string
          external_tx_id: string | null
          habit_id: string | null
          id: string
          inter_company: boolean
          line_no: number | null
          match_kinds: string[]
          match_status: string
          match_type: string | null
          memo: string | null
          note: string | null
          occurred_at: string
          pair_tx_id: string | null
          raw_text: string | null
          source: string
          sync_run_id: string | null
          time_known: boolean
          to_account_id: string | null
          tx_date: string
          tx_fingerprint: string
        }
        SetofOptions: {
          from: "*"
          to: "bank_transactions"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      _bank_target_apply: {
        Args: {
          p_amount: number
          p_ref: string
          p_source: string
          p_tx: string
          p_undo: boolean
        }
        Returns: undefined
      }
      _bank_target_apply_payroll: {
        Args: { p_amount: number; p_ref: string; p_tx: string; p_undo: boolean }
        Returns: undefined
      }
      _bank_target_apply_tax: {
        Args: { p_amount: number; p_ref: string; p_tx: string; p_undo: boolean }
        Returns: undefined
      }
      _bank_target_kind: { Args: { p_kind: string }; Returns: string }
      _bank_targets: {
        Args: Record<PropertyKey, never>
        Returns: {
          amount: number
          company_id: string
          due_on: string
          kind: string
          ref_id: string
          source: string
          title: string
        }[]
      }
      _bank_targets_payroll: {
        Args: Record<PropertyKey, never>
        Returns: {
          amount: number
          company_id: string
          due_on: string
          kind: string
          ref_id: string
          title: string
        }[]
      }
      _bank_targets_tax: {
        Args: Record<PropertyKey, never>
        Returns: {
          amount: number
          company_id: string
          due_on: string
          kind: string
          ref_id: string
          title: string
        }[]
      }
      _bank_text_fits: {
        Args: { p: string; p_account: string }
        Returns: boolean
      }
      _bank_text_hint: { Args: { p: string }; Returns: string }
      _bill_customer: { Args: { p_customer: string }; Returns: string }
      _board_name: { Args: { p: string }; Returns: string }
      _can_add_doc_file: { Args: { p_name: string }; Returns: boolean }
      _can_drop_doc_file: { Args: { p_name: string }; Returns: boolean }
      _can_edit_customers: {
        Args: Record<PropertyKey, never>
        Returns: boolean
      }
      _can_manage_bank: { Args: Record<PropertyKey, never>; Returns: boolean }
      _can_manage_documents: {
        Args: Record<PropertyKey, never>
        Returns: boolean
      }
      _can_manage_insurance: {
        Args: Record<PropertyKey, never>
        Returns: boolean
      }
      _can_manage_knowledge: {
        Args: Record<PropertyKey, never>
        Returns: boolean
      }
      _can_manage_payroll: {
        Args: Record<PropertyKey, never>
        Returns: boolean
      }
      _can_manage_receivables: {
        Args: Record<PropertyKey, never>
        Returns: boolean
      }
      _can_manage_tax_invoices: {
        Args: Record<PropertyKey, never>
        Returns: boolean
      }
      _can_open_chat_file: { Args: { p_name: string }; Returns: boolean }
      _can_read_doc_file: { Args: { p_name: string }; Returns: boolean }
      _can_run_stock_count: {
        Args: Record<PropertyKey, never>
        Returns: boolean
      }
      _can_see_part_cost: { Args: Record<PropertyKey, never>; Returns: boolean }
      _can_see_receivables: {
        Args: Record<PropertyKey, never>
        Returns: boolean
      }
      _can_stock_count: { Args: { p_people: Json }; Returns: boolean }
      _can_view_accounting: {
        Args: Record<PropertyKey, never>
        Returns: boolean
      }
      _can_view_bank: { Args: Record<PropertyKey, never>; Returns: boolean }
      _can_view_documents: {
        Args: Record<PropertyKey, never>
        Returns: boolean
      }
      _can_view_payroll: { Args: Record<PropertyKey, never>; Returns: boolean }
      _can_work_month: { Args: { p_write?: boolean }; Returns: boolean }
      _can_write_books: { Args: Record<PropertyKey, never>; Returns: boolean }
      _close_merging: { Args: Record<PropertyKey, never>; Returns: boolean }
      _close_refuse: {
        Args: { p_date: string; p_what: string }
        Returns: undefined
      }
      _close_totals: { Args: { p_from: string; p_to: string }; Returns: Json }
      _company_base: {
        Args: { p_id: string; p_origin: string }
        Returns: {
          branch: string
          on_date: string
          scope: string
        }[]
      }
      _company_buys: {
        Args: { p_from: string; p_to: string }
        Returns: {
          amount: number
          company_id: string
          d: string
          how: string
          origin: string
          ref_id: string
        }[]
      }
      _company_label: {
        Args: { p_id: string; p_origin: string }
        Returns: {
          branch: string
          party: string
          title: string
        }[]
      }
      _company_of: {
        Args: { p_id: string; p_origin: string }
        Returns: {
          company_id: string
          how: string
        }[]
      }
      _company_of_sale_invoice: {
        Args: { p_customer: string; p_on: string; p_total: number }
        Returns: string
      }
      _company_rule: {
        Args: { p_branch: string; p_on: string; p_scope: string }
        Returns: string
      }
      _company_sales: {
        Args: { p_from: string; p_to: string }
        Returns: {
          company_id: string
          customer_id: string
          d: string
          how: string
          item: string
          line_id: string
          origin: string
          origin_id: string
          qty: number
          spec: string
          src: string
          supply: number
          tax_type: string
          total: number
          vat: number
        }[]
      }
      _customer_rebill: { Args: { p_customer: string }; Returns: Json }
      _deduct_guess: {
        Args: { p_category: string; p_proof: string }
        Returns: {
          ok: boolean
          reason: string
        }[]
      }
      _doc_attach: {
        Args: { p_files: Json; p_id: string; p_type: string }
        Returns: number
      }
      _doc_destroy: {
        Args: { p_id: string; p_reason: string }
        Returns: string[]
      }
      _doc_fill: {
        Args: { p_auto: Json; p_body: string; p_data: Json; p_fields: Json }
        Returns: string
      }
      _doc_is_admin: { Args: Record<PropertyKey, never>; Returns: boolean }
      _doc_json: {
        Args: {
          d: Omit<
            Database["public"]["Tables"]["company_documents"]["Row"],
            Database["public"]["Tables"]["company_documents"]["ComputedFields"]
          >
          p_level: string
        }
        Returns: Json
      }
      _doc_keep_reason: {
        Args: {
          d: Omit<
            Database["public"]["Tables"]["company_documents"]["Row"],
            Database["public"]["Tables"]["company_documents"]["ComputedFields"]
          >
        }
        Returns: string
      }
      _doc_keep_until: {
        Args: {
          d: Omit<
            Database["public"]["Tables"]["company_documents"]["Row"],
            Database["public"]["Tables"]["company_documents"]["ComputedFields"]
          >
        }
        Returns: string
      }
      _doc_level: {
        Args: {
          d: Omit<
            Database["public"]["Tables"]["company_documents"]["Row"],
            Database["public"]["Tables"]["company_documents"]["ComputedFields"]
          >
        }
        Returns: string
      }
      _doc_log_add: {
        Args: {
          p_action: string
          p_detail?: string
          p_id: string
          p_title: string
          p_type: string
        }
        Returns: undefined
      }
      _doc_no_resident: { Args: { p: string[] }; Returns: undefined }
      _due_feed_all: {
        Args: { p_today: string; p_until: string }
        Returns: {
          area: string
          audience: string
          due_on: string
          people: string[]
          source: string
          source_id: string
          title: string
          url: string
        }[]
      }
      _due_feed_bill: {
        Args: { p_today: string; p_until: string }
        Returns: {
          area: string
          audience: string
          due_on: string
          people: string[]
          source_id: string
          title: string
          url: string
        }[]
      }
      _due_feed_board: {
        Args: { p_today: string; p_until: string }
        Returns: {
          area: string
          audience: string
          due_on: string
          people: string[]
          source_id: string
          title: string
          url: string
        }[]
      }
      _due_feed_debt: {
        Args: { p_today: string; p_until: string }
        Returns: {
          area: string
          audience: string
          due_on: string
          people: string[]
          source_id: string
          title: string
          url: string
        }[]
      }
      _due_feed_document: {
        Args: { p_today: string; p_until: string }
        Returns: {
          area: string
          audience: string
          due_on: string
          people: string[]
          source_id: string
          title: string
          url: string
        }[]
      }
      _due_feed_filing: {
        Args: { p_today: string; p_until: string }
        Returns: {
          area: string
          audience: string
          due_on: string
          people: string[]
          source_id: string
          title: string
          url: string
        }[]
      }
      _due_feed_item: {
        Args: { p_today: string; p_until: string }
        Returns: {
          area: string
          audience: string
          due_on: string
          people: string[]
          source_id: string
          title: string
          url: string
        }[]
      }
      _due_feed_loan: {
        Args: { p_today: string; p_until: string }
        Returns: {
          area: string
          audience: string
          due_on: string
          people: string[]
          source_id: string
          title: string
          url: string
        }[]
      }
      _due_feed_loan_interest: {
        Args: { p_today: string; p_until: string }
        Returns: {
          area: string
          audience: string
          due_on: string
          people: string[]
          source_id: string
          title: string
          url: string
        }[]
      }
      _due_feed_payroll: {
        Args: { p_today: string; p_until: string }
        Returns: {
          area: string
          audience: string
          due_on: string
          people: string[]
          source_id: string
          title: string
          url: string
        }[]
      }
      _due_feed_promise: {
        Args: { p_today: string; p_until: string }
        Returns: {
          area: string
          audience: string
          due_on: string
          people: string[]
          source_id: string
          title: string
          url: string
        }[]
      }
      _due_feed_purchase: {
        Args: { p_today: string; p_until: string }
        Returns: {
          area: string
          audience: string
          due_on: string
          people: string[]
          source_id: string
          title: string
          url: string
        }[]
      }
      _due_feed_receivable: {
        Args: { p_today: string; p_until: string }
        Returns: {
          area: string
          audience: string
          due_on: string
          people: string[]
          source_id: string
          title: string
          url: string
        }[]
      }
      _due_feed_settle: {
        Args: { p_today: string; p_until: string }
        Returns: {
          area: string
          audience: string
          due_on: string
          people: string[]
          source_id: string
          title: string
          url: string
        }[]
      }
      _due_feed_sign: {
        Args: { p_today: string; p_until: string }
        Returns: {
          area: string
          audience: string
          due_on: string
          people: string[]
          source_id: string
          title: string
          url: string
        }[]
      }
      _due_feed_staff_move: {
        Args: { p_today: string; p_until: string }
        Returns: {
          area: string
          audience: string
          due_on: string
          people: string[]
          source_id: string
          title: string
          url: string
        }[]
      }
      _due_feed_stock_count: {
        Args: { p_today: string; p_until: string }
        Returns: {
          area: string
          audience: string
          due_on: string
          people: string[]
          source_id: string
          title: string
          url: string
        }[]
      }
      _due_feed_tax: {
        Args: { p_today: string; p_until: string }
        Returns: {
          area: string
          audience: string
          due_on: string
          people: string[]
          source_id: string
          title: string
          url: string
        }[]
      }
      _due_feed_vehicle: {
        Args: { p_today: string; p_until: string }
        Returns: {
          area: string
          audience: string
          due_on: string
          people: string[]
          source_id: string
          title: string
          url: string
        }[]
      }
      _due_fill: {
        Args: { p_from: string; p_key?: string; p_to: string }
        Returns: number
      }
      _due_item_json: {
        Args: {
          p: Omit<
            Database["public"]["Tables"]["due_items"]["Row"],
            Database["public"]["Tables"]["due_items"]["ComputedFields"]
          >
          p_today: string
          p_uid: string
        }
        Returns: Json
      }
      _due_item_seen: {
        Args: {
          p: Omit<
            Database["public"]["Tables"]["due_items"]["Row"],
            Database["public"]["Tables"]["due_items"]["ComputedFields"]
          >
          p_uid: string
        }
        Returns: boolean
      }
      _due_names: { Args: { p: string[] }; Returns: string }
      _due_ok: { Args: { p_audience: string; p_uid: string }; Returns: boolean }
      _due_rule_covered: { Args: { p_rule: string }; Returns: boolean }
      _employee_keep_reasons: { Args: { p_id: string }; Returns: string[] }
      _employee_resident_store: {
        Args: { p_employee: string; p_value: string }
        Returns: string
      }
      _expense_vat: {
        Args: { p_from: string; p_to: string }
        Returns: {
          amount: number
          branch: string
          category: string
          checked_by: string
          company_id: string
          d: string
          description: string
          guests: string
          how: string
          id: string
          linked: boolean
          method: string
          ok: boolean
          owned: boolean
          proof: string
          reason: string
          vat: number
          vendor: string
        }[]
      }
      _fa_schedule: {
        Args: { p_id: string; p_until: string }
        Returns: {
          accumulated: number
          amount: number
          m: string
        }[]
      }
      _filing_from_history: { Args: { p_history: string }; Returns: undefined }
      _filing_json: {
        Args: {
          f: Omit<
            Database["public"]["Tables"]["machine_filings"]["Row"],
            Database["public"]["Tables"]["machine_filings"]["ComputedFields"]
          >
        }
        Returns: Json
      }
      _filing_put: {
        Args: {
          p_history: string
          p_kind: string
          p_machine: string
          p_on: string
        }
        Returns: undefined
      }
      _filing_target: {
        Args: { p_class: string; p_kind: string; p_type: string }
        Returns: boolean
      }
      _fld: {
        Args: {
          p_hint?: string
          p_key: string
          p_options?: string[]
          p_required?: boolean
          p_type: string
        }
        Returns: Json
      }
      _flow_can: {
        Args: { p_flow: string; p_write: boolean }
        Returns: boolean
      }
      _flow_can_hire: { Args: { p_write: boolean }; Returns: boolean }
      _flow_can_leave_job: { Args: { p_write: boolean }; Returns: boolean }
      _flow_can_month_close: { Args: { p_write: boolean }; Returns: boolean }
      _flow_can_payday: { Args: { p_write: boolean }; Returns: boolean }
      _flow_can_sale_close: { Args: { p_write: boolean }; Returns: boolean }
      _flow_can_vat_prep: { Args: { p_write: boolean }; Returns: boolean }
      _flow_facts: {
        Args: { p_company: string; p_flow: string; p_subject: string }
        Returns: Json
      }
      _flow_facts_hire: {
        Args: { p_company: string; p_subject: string }
        Returns: Json
      }
      _flow_facts_leave_job: {
        Args: { p_company: string; p_subject: string }
        Returns: Json
      }
      _flow_facts_month_close: {
        Args: { p_company: string; p_subject: string }
        Returns: Json
      }
      _flow_facts_payday: {
        Args: { p_company: string; p_subject: string }
        Returns: Json
      }
      _flow_facts_sale_close: {
        Args: { p_company: string; p_subject: string }
        Returns: Json
      }
      _flow_facts_vat_prep: {
        Args: { p_company: string; p_subject: string }
        Returns: Json
      }
      _flow_suggest: { Args: { p_flow: string }; Returns: Json }
      _flow_suggest_hire: { Args: Record<PropertyKey, never>; Returns: Json }
      _flow_suggest_leave_job: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      _flow_suggest_month_close: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      _flow_suggest_payday: { Args: Record<PropertyKey, never>; Returns: Json }
      _flow_suggest_sale_close: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      _flow_suggest_vat_prep: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      _fp_names: {
        Args: Record<PropertyKey, never>
        Returns: {
          branch: string
          employee_id: string
          fp_name: string
          ignored: boolean
        }[]
      }
      _fp_unknown: {
        Args: { p_from: string; p_to: string }
        Returns: {
          branch: string
          days: number
          fp_name: string
        }[]
      }
      _gl_adjust: {
        Args: { p_all: boolean; p_frozen: string; p_start: string }
        Returns: number
      }
      _gl_admin: { Args: Record<PropertyKey, never>; Returns: boolean }
      _gl_balanced: { Args: { p: Json }; Returns: boolean }
      _gl_clip: { Args: { n?: number; p: string }; Returns: string }
      _gl_date: { Args: { p: string; p_what: string }; Returns: string }
      _gl_draft: {
        Args: { p_from: string; p_to: string }
        Returns: {
          bizno: string
          book: string
          branch: string
          company_id: string
          d: string
          flags: string[]
          grp: string
          key: string
          lines: Json
          memo: string
          origin_id: string
          origin_type: string
          partner: string
          secret: boolean
          source: string
          vat: Json
        }[]
      }
      _gl_draft_assets: {
        Args: { p_from: string; p_to: string }
        Returns: {
          branch: string
          company_id: string
          d: string
          flags: string[]
          key: string
          lines: Json
          memo: string
          partner: string
        }[]
      }
      _gl_flat: {
        Args: { p_br: string; p_co: string; p_keys: string[]; p_until: string }
        Returns: {
          amt: number
          d: string
          i: number
          k: string
          m: string
          opening: boolean
          p: string
          secret: boolean
          vid: string
        }[]
      }
      _gl_lines: {
        Args: { p_amounts: number[]; p_keys: string[] }
        Returns: Json
      }
      _gl_log: {
        Args: {
          p_act: string
          p_now: Json
          p_ref: string
          p_was: Json
          p_what: string
        }
        Returns: undefined
      }
      _gl_machine_cost: {
        Args: { p_history: string }
        Returns: {
          cost: number
          how: string
        }[]
      }
      _gl_manual_json: {
        Args: {
          m: Omit<
            Database["public"]["Tables"]["gl_manual"]["Row"],
            Database["public"]["Tables"]["gl_manual"]["ComputedFields"]
          >
        }
        Returns: Json
      }
      _gl_manual_lines: { Args: { p: Json; p_strict: boolean }; Returns: Json }
      _gl_manual_post: { Args: { p_id: string }; Returns: undefined }
      _gl_manual_ready: {
        Args: { p_d: string; p_lines: Json }
        Returns: undefined
      }
      _gl_money_key: {
        Args: { p_method: string; p_what: string }
        Returns: string
      }
      _gl_sync: { Args: { p_all?: boolean }; Returns: Json }
      _gl_total: { Args: { p: Json }; Returns: number }
      _has_paper: { Args: { p_emp: string; p_key: string }; Returns: boolean }
      _hr_auto: {
        Args: {
          m: Omit<
            Database["public"]["Tables"]["hr_moves"]["Row"],
            Database["public"]["Tables"]["hr_moves"]["ComputedFields"]
          >
          p_key: string
        }
        Returns: boolean
      }
      _hr_done: {
        Args: {
          t: Omit<
            Database["public"]["Tables"]["hr_tasks"]["Row"],
            Database["public"]["Tables"]["hr_tasks"]["ComputedFields"]
          >
        }
        Returns: boolean
      }
      _hr_missing: { Args: { p_emp: string }; Returns: string[] }
      _hr_open_work: { Args: { p_emp: string }; Returns: Json }
      _hr_step: { Args: { p_move: string; p_step: string }; Returns: Json }
      _hr_suggest: { Args: { p_kind: string }; Returns: Json }
      _hr_task_json: {
        Args: {
          t: Omit<
            Database["public"]["Tables"]["hr_tasks"]["Row"],
            Database["public"]["Tables"]["hr_tasks"]["ComputedFields"]
          >
        }
        Returns: Json
      }
      _insurance_left: {
        Args: { p_id: string }
        Returns: {
          account: string
          billed: number
          discounted: number
          received: number
          remaining: number
          who: string
        }[]
      }
      _insurance_parts_stock: {
        Args: { p_back: boolean; p_parts: Json }
        Returns: undefined
      }
      _insurer_account: { Args: { p_company: string }; Returns: string }
      _inv_group: { Args: { p_kind: string; p_op: string }; Returns: string }
      _inv_kind: { Args: { p_reason: string }; Returns: string }
      _inv_ref_cost: {
        Args: { p_code: string; p_purchase: number }
        Returns: number
      }
      _inv_valued_moves: {
        Args: { p_code?: string; p_to: string }
        Returns: {
          actor_name: string
          amount: number
          at: string
          avg_after: number
          branch: string
          cost: number
          grp: string
          id: number
          kind: string
          move_date: string
          op: string
          part_code: string
          part_name: string
          qty: number
          qty_after: number
          reason: string
          ref_id: string
          ref_type: string
        }[]
      }
      _is_closed_date: { Args: { p_date: string }; Returns: boolean }
      _is_closed_sheet: {
        Args: { p_created: string; p_month: string }
        Returns: boolean
      }
      _is_my_employee: { Args: { p_id: string }; Returns: boolean }
      _is_walkin: { Args: { p_customer: string }; Returns: boolean }
      _is_yanmar_hq: { Args: { p: string }; Returns: boolean }
      _keep_until: {
        Args: {
          p_ended: string
          p_from: string
          p_issued: string
          p_resigned: string
          p_years: number
        }
        Returns: string
      }
      _last_sunday: { Args: { p_month: string }; Returns: string }
      _ledger_app_set: {
        Args: { p_key: string; p_new: Json; p_old: Json }
        Returns: undefined
      }
      _ledger_app_snap: { Args: { p_key: string }; Returns: Json }
      _ledger_balance: { Args: { p_customer: string }; Returns: number }
      _ledger_carry_adjust: {
        Args: {
          p_changes: Json
          p_code: string
          p_customer: string
          p_state: string
        }
        Returns: Json
      }
      _ledger_carry_fix: {
        Args: {
          p_code: string
          p_customer: string
          p_move: string
          p_sign: number
          p_state: string
        }
        Returns: Json
      }
      _ledger_carry_follow: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      _ledger_carry_log: {
        Args: { p_carry: Json; p_customer: string; p_fix: string }
        Returns: undefined
      }
      _ledger_carry_rows: {
        Args: { p_key: string }
        Returns: {
          a: number
          at: string
          ref: string
          src: string
        }[]
      }
      _ledger_carry_undo: {
        Args: { p_after: number; p_amount: number; p_at: string; p_key: string }
        Returns: boolean
      }
      _ledger_delete: { Args: { p: Json }; Returns: Json }
      _ledger_delta: {
        Args: {
          p_discount: number
          p_kind: string
          p_paid: number
          p_total: number
        }
        Returns: number
      }
      _ledger_edit: { Args: { p: Json }; Returns: Json }
      _ledger_line: {
        Args: {
          p_code: string
          p_customer: string
          p_date: string
          p_discount: number
          p_free: boolean
          p_kind: string
          p_n: number
          p_name: string
          p_origin: string
          p_origin_id: string
          p_paid: number
          p_qty: number
          p_spec: string
          p_total: number
          p_unit_price: number
        }
        Returns: undefined
      }
      _ledger_line_changes: {
        Args: Record<PropertyKey, never>
        Returns: {
          a: number
          at: string
          code: string
          customer_id: string
          d: string
          ref: string
          src: string
        }[]
      }
      _ledger_line_content: { Args: { p: Json }; Returns: Json }
      _ledger_line_snap: {
        Args: {
          e: Omit<
            Database["public"]["Tables"]["ledger_entries"]["Row"],
            Database["public"]["Tables"]["ledger_entries"]["ComputedFields"]
          >
        }
        Returns: Json
      }
      _ledger_line_touched: {
        Args: { p_after: string; p_key: string }
        Returns: boolean
      }
      _ledger_move: { Args: { p: Json }; Returns: Json }
      _ledger_move_payment: {
        Args: {
          p_from: string
          p_move: string
          p_payment: string
          p_to: string
        }
        Returns: number
      }
      _ledger_rebuild: { Args: Record<PropertyKey, never>; Returns: Json }
      _limit_from: {
        Args: { _acks: string[]; _start: string; _years: number }
        Returns: {
          base_on: string
          until_on: string
        }[]
      }
      _link_tax_invoice_vendors: { Args: { p_no?: string }; Returns: number }
      _loan_alert_recipients: { Args: { p_notify: string }; Returns: string[] }
      _loan_business_day: { Args: { p: string }; Returns: string }
      _loan_refresh: { Args: { p_loan: string }; Returns: undefined }
      _machine_brief: {
        Args: {
          m: Omit<
            Database["public"]["Tables"]["machines"]["Row"],
            Database["public"]["Tables"]["machines"]["ComputedFields"]
          >
        }
        Returns: Json
      }
      _machine_merge_blocks: {
        Args: {
          d: Omit<
            Database["public"]["Tables"]["machines"]["Row"],
            Database["public"]["Tables"]["machines"]["ComputedFields"]
          >
          s: Omit<
            Database["public"]["Tables"]["machines"]["Row"],
            Database["public"]["Tables"]["machines"]["ComputedFields"]
          >
        }
        Returns: string[]
      }
      _machine_mounts: { Args: { p_ids: string[] }; Returns: Json }
      _machine_remount: { Args: { p: Json }; Returns: undefined }
      _machine_sale_net: { Args: { p_sale: string }; Returns: number }
      _machine_sale_walkin: {
        Args: { p_branch: string; p_method: string; p_sale: string }
        Returns: undefined
      }
      _machine_trade_chain: {
        Args: { p_ids: string[]; p_up: boolean }
        Returns: string[]
      }
      _machine_trade_label: { Args: { p_id: string }; Returns: string }
      _machine_trades_delete: { Args: { p_ids: string[] }; Returns: Json }
      _machine_trades_move: {
        Args: { p_from: string; p_ids: string[]; p_move: string; p_to: string }
        Returns: Json
      }
      _machine_trades_restore: { Args: { p: Json }; Returns: undefined }
      _merge_customers_before_tax: {
        Args: { p_dst: string; p_reason?: string; p_src: string }
        Returns: Json
      }
      _merge_customers_core: {
        Args: { p_dst: string; p_reason?: string; p_src: string }
        Returns: Json
      }
      _merge_machines_core: { Args: { p: Json }; Returns: Json }
      _mg_flow: {
        Args: {
          p_in: boolean
          p_loan: boolean
          p_today: string
          p_until: string
          p_vendor: boolean
          p_yanmar: boolean
        }
        Returns: {
          amount: number
          kind: string
          on_day: string
          title: string
          url: string
        }[]
      }
      _mg_payroll: { Args: { p_from: string; p_to: string }; Returns: Json }
      _mg_sales: { Args: { p_today: string }; Returns: Json }
      _min_text: { Args: { p: number }; Returns: string }
      _mount_stock_attachment: {
        Args: { p_host: string; p_unit: string }
        Returns: Json
      }
      _name_key: { Args: { p_name: string }; Returns: string }
      _old_sale_history: { Args: { p_machine: string }; Returns: string }
      _outside_sales: {
        Args: { p_from: string; p_to: string }
        Returns: {
          amount: number
          branch: string
          buyer: string
          id: string
          kind: string
          label: string
          machine_id: string
          method: string
          sale_date: string
          state: string
          suggest_id: string
          suggest_name: string
          why: string
        }[]
      }
      _part_id_for: {
        Args: { p_name: string; p_number: string; p_unit: string }
        Returns: string
      }
      _party_core: { Args: { p: string }; Returns: string }
      _party_keys: { Args: { p: string }; Returns: string[] }
      _pay_account_key: { Args: Record<PropertyKey, never>; Returns: string }
      _pay_rate: {
        Args: { p_company: string; p_kind: string; p_on: string }
        Returns: {
          amount: number | null
          base_max: number | null
          base_min: number | null
          checked_on: string | null
          co_rate: number | null
          company_id: string | null
          emp_rate: number | null
          fee_max: number | null
          fee_min: number | null
          id: string
          kind: string
          note: string | null
          source_url: string | null
          starts_on: string
          status: string
          updated_at: string
          updated_by_name: string | null
          valid_to: string | null
        }
        SetofOptions: {
          from: "*"
          to: "payroll_rates"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      _pay_terms_used: { Args: { p_terms: string }; Returns: boolean }
      _payout_is_mine: {
        Args: { p_employee: string; p_name: string }
        Returns: boolean
      }
      _payout_row: { Args: { p: Json }; Returns: string }
      _payroll_amounts: {
        Args: { p_slip: string; p_until?: string }
        Returns: Json
      }
      _payroll_build: { Args: { p_slip: string }; Returns: undefined }
      _payroll_changed: { Args: { p_run: string }; Returns: string[] }
      _payroll_checks: { Args: { p_run: string }; Returns: Json }
      _payroll_level: { Args: Record<PropertyKey, never>; Returns: string }
      _payroll_lock: {
        Args: { p_company: string; p_month: string }
        Returns: undefined
      }
      _payroll_need: { Args: { p_write: boolean }; Returns: undefined }
      _payroll_open: {
        Args: { p_rev: number; p_run: string }
        Returns: {
          basis: string
          built_at: string
          closing_id: string | null
          closing_rev: number | null
          company_cost: number
          company_id: string
          confirmed_at: string | null
          confirmed_by_name: string | null
          created_at: string
          deducted: number
          gross: number
          head_count: number
          id: string
          kind: string
          net: number
          note: string | null
          parent_run_id: string | null
          pay_date: string
          pay_month: string
          rev: number
          status: string
          tax_free: number
        }
        SetofOptions: {
          from: "*"
          to: "payroll_runs"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      _payroll_pay_date: {
        Args: { p_company: string; p_month: string }
        Returns: string
      }
      _payroll_people: {
        Args: { p_closing: string; p_month: string }
        Returns: {
          company_id: string
          employee_id: string
          name: string
          terms_id: string
        }[]
      }
      _payroll_prev: { Args: { p_run: string }; Returns: string }
      _payroll_put: {
        Args: {
          p_calc: number
          p_code: string
          p_formula: string
          p_qty: number
          p_slip: string
          p_unit: string
        }
        Returns: string
      }
      _payroll_remits_sync: {
        Args: { p_company: string; p_ins_month: string; p_tax_month: string }
        Returns: undefined
      }
      _payroll_say: {
        Args: {
          p_action: string
          p_detail?: Json
          p_employee: string
          p_note?: string
          p_run: string
        }
        Returns: undefined
      }
      _payroll_sum: { Args: { p_run: string }; Returns: undefined }
      _payslip_doc: { Args: { p_slip: string }; Returns: Json }
      _prep_items_of: { Args: { p_labels: string[] }; Returns: Json }
      _prep_template_for: { Args: { p_machine: string }; Returns: Json }
      _privacy_rows: {
        Args: { p_item: string }
        Returns: {
          at: string
          id: string
          label: string
          n: number
          ok: boolean
          sub: string
        }[]
      }
      _promise_views: {
        Args: { p_today: string }
        Returns: {
          amount: number
          customer_id: string
          done_on: string
          id: string
          promised_on: string
          received: number
          state: string
        }[]
      }
      _proof_guess: {
        Args: { p_card: string; p_method: string; p_source: string }
        Returns: string
      }
      _purchase_open_dues: {
        Args: Record<PropertyKey, never>
        Returns: {
          branch: string
          due_date: string
          id: string
          is_yanmar: boolean
          purchase_date: string
          remaining: number
          vendor_id: string
          vendor_name: string
        }[]
      }
      _push_endpoint_ok: { Args: { p_endpoint: string }; Returns: boolean }
      _receivable_limits: {
        Args: { p_customer?: string; p_on: string }
        Returns: {
          account_id: string
          book_base: string
          book_until: string
          claim_key: string
          claim_on: string
          debtor_id: string
          open_amount: number
          proof_base: string
          proof_until: string
          title: string
          years: number
        }[]
      }
      _refresh_all_customer_accounts: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      _refresh_customer_account: {
        Args: { p_customer: string; p_force?: boolean }
        Returns: string
      }
      _restore_row: {
        Args: { p_data: Json; p_table: string }
        Returns: undefined
      }
      _sale_cancelled: { Args: { p_history: string }; Returns: boolean }
      _sale_flaw_hints: { Args: { p_history: string }; Returns: Json }
      _sale_trade_ins: { Args: { p_history: string }; Returns: string[] }
      _save_claim: { Args: { p: Json; p_kind: string }; Returns: Json }
      _save_done: { Args: { p: Json; p_result: Json }; Returns: Json }
      _save_yanmar_early_statement: { Args: { p: Json }; Returns: string }
      _signed_hash: {
        Args: {
          d: Omit<
            Database["public"]["Tables"]["signed_docs"]["Row"],
            Database["public"]["Tables"]["signed_docs"]["ComputedFields"]
          >
        }
        Returns: string
      }
      _signed_level: {
        Args: {
          d: Omit<
            Database["public"]["Tables"]["signed_docs"]["Row"],
            Database["public"]["Tables"]["signed_docs"]["ComputedFields"]
          >
        }
        Returns: string
      }
      _staff_branch: { Args: { p_names: string }; Returns: string }
      _stock_entry: {
        Args: {
          e: Omit<
            Database["public"]["Tables"]["stock_count_entries"]["Row"],
            Database["public"]["Tables"]["stock_count_entries"]["ComputedFields"]
          >
        }
        Returns: Json
      }
      _stock_loc: { Args: { p: string }; Returns: string }
      _stock_repair_sale:
        | { Args: { p_date: string; p_machine: string }; Returns: string }
        | {
            Args: { p_created: string; p_date: string; p_machine: string }
            Returns: string
          }
      _stock_repair_sums: {
        Args: { p_machine: string; p_sale: string; p_until?: string }
        Returns: {
          labor: number
          n: number
          parts: number
        }[]
      }
      _tax_allocate: {
        Args: {
          p_amount: number
          p_invoice: Omit<
            Database["public"]["Tables"]["tax_invoices"]["Row"],
            Database["public"]["Tables"]["tax_invoices"]["ComputedFields"]
          >
          p_target: string
          p_total: number
          p_type: string
        }
        Returns: number
      }
      _tax_biz_digits: { Args: { p: string }; Returns: string }
      _tax_date: {
        Args: { p: string; p_at: number; p_what: string }
        Returns: string
      }
      _tax_has_resident: { Args: { p: string }; Returns: boolean }
      _tax_invoice_refresh: { Args: { p_invoice: string }; Returns: undefined }
      _tax_mask: { Args: { p: string }; Returns: string }
      _tax_open_check: {
        Args: { p_date: string; p_what: string }
        Returns: undefined
      }
      _tax_own_numbers: { Args: Record<PropertyKey, never>; Returns: string[] }
      _tax_package_json: { Args: { p_id: string }; Returns: Json }
      _tax_payroll_hint: {
        Args: { p_company: string; p_from: string; p_to: string }
        Returns: number
      }
      _tax_purchase_full: {
        Args: { p_purchase: string; p_return: boolean; p_total: number }
        Returns: boolean
      }
      _tax_qty: {
        Args: { p: string; p_at: number; p_what: string }
        Returns: number
      }
      _tax_resident_loose: { Args: Record<PropertyKey, never>; Returns: string }
      _tax_schedule: {
        Args: { p_from: string; p_to: string }
        Returns: {
          alt: boolean
          ask: string
          company_id: string
          due_on: string
          note: string
          pay: boolean
          period_from: string
          period_key: string
          period_to: string
          rule_key: string
          sure: boolean
          title: string
        }[]
      }
      _tax_sub_no: { Args: { p: string }; Returns: string }
      _tax_take_purchase_invoice: {
        Args: { p_invoice: string }
        Returns: {
          company_id: string
          counterparty_biz_no: string | null
          counterparty_ceo: string | null
          counterparty_email: string | null
          counterparty_id_type: string
          counterparty_name: string
          created_at: string
          created_by: string | null
          created_by_name: string | null
          customer_id: string | null
          direction: string
          doc_kind: string
          id: string
          ignore_reason: string | null
          is_modified: boolean
          issue_date: string | null
          nts_confirm_num: string | null
          nts_send_date: string | null
          purpose_type: string | null
          raw_summary: NonNullable<Json>
          reconcile_status: string
          source: string
          supply_amount: number
          tax_type: string
          total_amount: number
          updated_at: string
          vat_amount: number
          vendor_id: string | null
          write_date: string
        }
        SetofOptions: {
          from: "*"
          to: "tax_invoices"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      _tax_text: { Args: { p: string; p_max: number }; Returns: string }
      _tax_won: {
        Args: { p: string; p_at: number; p_what: string }
        Returns: number
      }
      _template_ok: { Args: { p_who: string }; Returns: boolean }
      _trade_in_link: {
        Args: {
          p_machine: string
          p_price: number
          p_sale: string
          p_trade: string
        }
        Returns: string
      }
      _trash_block_reason: { Args: { p_tx: number }; Returns: string }
      _trash_block_reason_before_tax: {
        Args: { p_tx: number }
        Returns: string
      }
      _trash_priority: { Args: { p_table: string }; Returns: number }
      _unit_from_attachment: {
        Args: {
          a: Omit<
            Database["public"]["Tables"]["machine_attachments"]["Row"],
            Database["public"]["Tables"]["machine_attachments"]["ComputedFields"]
          >
          p_backup?: Json
          p_strict?: boolean
        }
        Returns: Json
      }
      _vat_buys: {
        Args: { p_company: string; p_from: string; p_to: string }
        Returns: {
          biz_no: string
          category: string
          d: string
          id: string
          item: string
          linked: boolean
          party: string
          reason: string
          src: string
          state: string
          supply: number
          vat: number
        }[]
      }
      _vat_diffs: {
        Args: { p_company: string; p_from: string; p_sales: Json; p_to: string }
        Returns: {
          book_supply: number
          book_vat: number
          customer_id: string
          inv_supply: number
          inv_vat: number
          name: string
        }[]
      }
      _vat_filed: {
        Args: { p_company: string; p_on: string }
        Returns: boolean
      }
      _vat_period: { Args: { p_key: string }; Returns: Record<string, unknown> }
      _vat_ready: {
        Args: { p_company: string; p_from: string; p_key: string; p_to: string }
        Returns: Json
      }
      _vat_sales: { Args: { p_from: string; p_to: string }; Returns: Json }
      _vendor_biz_fmt: { Args: { p: string }; Returns: string }
      _walkin_customer: { Args: { p_branch: string }; Returns: string }
      _won: { Args: { p: number }; Returns: string }
      _work_answer_drop: {
        Args: { p_date: string; p_employee: string }
        Returns: boolean
      }
      _work_closed_month: { Args: { p_date: string }; Returns: string }
      _work_closed_refuse: { Args: { p_date: string }; Returns: undefined }
      _work_month_locked: { Args: { p_month: string }; Returns: string }
      _work_period: {
        Args: { p_month: string }
        Returns: Record<string, unknown>
      }
      _work_person: {
        Args: { p_employee: string; p_from: string; p_to: string }
        Returns: Json
      }
      _work_rules_for: { Args: { p_from: string; p_to: string }; Returns: Json }
      _work_say: {
        Args: { p_action: string; p_month: string; p_note?: string }
        Returns: undefined
      }
      _work_staff: {
        Args: { p_from: string; p_to: string }
        Returns: {
          address: string | null
          birth_date: string | null
          branch: string | null
          company_id: string | null
          created_at: string | null
          emergency_contact: string | null
          employment_type: string | null
          id: string
          is_active: boolean
          join_date: string | null
          name: string
          notes: string | null
          overtime_hourly_rate: number | null
          phone: string | null
          position: string | null
          resident_number: string | null
          resigned_at: string | null
          salary: number | null
          team: string | null
          updated_at: string
          updated_by: string | null
          user_id: string | null
        }[]
        SetofOptions: {
          from: "*"
          to: "employees"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      _yanmar_bill_left: { Args: { p_id: string }; Returns: number }
      _yanmar_cash_dues: {
        Args: Record<PropertyKey, never>
        Returns: {
          amount: number
          branch: string
          by_bill: boolean
          due_on: string
          id: string
          settle_month: string
        }[]
      }
      _yanmar_file_json: { Args: { p_id: string }; Returns: Json }
      _yanmar_open_bills: {
        Args: Record<PropertyKey, never>
        Returns: {
          branch: string
          due_on: string
          id: string
          remaining: number
        }[]
      }
      _yanmar_purchase_retotal: {
        Args: { p_bill_on: string; p_cash_on: string; p_purchase: string }
        Returns: undefined
      }
      _zero_class: {
        Args: { p_item: string; p_origin: string; p_origin_id: string }
        Returns: string
      }
      _zero_ok: { Args: { p_class: string; p_on: string }; Returns: boolean }
      accounting_close_preview: { Args: { p_through: string }; Returns: Json }
      accounting_closed_through: {
        Args: Record<PropertyKey, never>
        Returns: string
      }
      accounting_export: {
        Args: { p_from: string; p_to: string }
        Returns: Json
      }
      add_board_parts_to_insurance: {
        Args: {
          p_insurance_repair_id: string
          p_part_ids: string[]
          p_prices?: Json
        }
        Returns: Json
      }
      add_customer_advance: { Args: { p: Json }; Returns: string }
      add_excluded_bank_account: { Args: { p_number: string }; Returns: string }
      add_loan_event: { Args: { p: Json }; Returns: string }
      add_machine_filing: { Args: { p_history: string }; Returns: undefined }
      add_machine_unit: { Args: { p: Json }; Returns: Json }
      add_used_machine: { Args: { p: Json }; Returns: Json }
      adjust_stock: { Args: { p: Json }; Returns: Json }
      ai_claim: { Args: { p_feature: string; p_user: string }; Returns: Json }
      ai_feature_today: { Args: { p_feature: string }; Returns: Json }
      ai_finish: {
        Args: {
          p_cache_read: number
          p_cache_write: number
          p_cost: number
          p_error: string
          p_id: string
          p_input: number
          p_model: string
          p_output: number
          p_status: string
        }
        Returns: undefined
      }
      ai_my_today: { Args: Record<PropertyKey, never>; Returns: Json }
      ai_spent_today: { Args: Record<PropertyKey, never>; Returns: Json }
      answer_payslip: {
        Args: { p_answer: string; p_slip: string }
        Returns: string
      }
      answer_work_report: {
        Args: { p_fixed: boolean; p_id: string; p_note?: string }
        Returns: string
      }
      apply_yanmar_settlement_line: {
        Args: { p_line: string; p_machines: string[]; p_overwrite?: boolean }
        Returns: Json
      }
      approve_bank_deposit: {
        Args: { _allocations: Json; _deposit_id: string }
        Returns: undefined
      }
      approve_bank_outflow_card_settlement: {
        Args: { p: Json }
        Returns: undefined
      }
      approve_bank_outflow_expense: { Args: { p: Json }; Returns: undefined }
      approve_bank_outflow_mix: { Args: { p: Json }; Returns: Json }
      approve_bank_outflow_transfer: { Args: { p: Json }; Returns: undefined }
      approve_bank_outflow_vendor: { Args: { p: Json }; Returns: undefined }
      ask_begin: {
        Args: {
          p_chat: string
          p_key: string
          p_meta?: Json
          p_question: string
          p_retry?: string
          p_user: string
        }
        Returns: Json
      }
      ask_board: {
        Args: { p_branch?: string; p_q?: string; p_stage?: string }
        Returns: Json
      }
      ask_book_page: { Args: { p_doc: string; p_page: number }; Returns: Json }
      ask_book_pages: { Args: { p_book?: string; p_q: string }; Returns: Json }
      ask_calendar: { Args: { p_from: string; p_to: string }; Returns: Json }
      ask_customer: { Args: { p_id: string }; Returns: Json }
      ask_customers: { Args: { p_q: string }; Returns: Json }
      ask_diagram_parts: {
        Args: { p_model?: string; p_q: string }
        Returns: Json
      }
      ask_finish: {
        Args: {
          p_answer: string
          p_content: string
          p_meta?: Json
          p_status: string
        }
        Returns: boolean
      }
      ask_history: {
        Args: { p_before?: string; p_limit?: number; p_q?: string }
        Returns: {
          id: string
          last_at: string
          snippet: string
          title: string
        }[]
      }
      ask_machine: { Args: { p_id: string }; Returns: Json }
      ask_machines: { Args: { p_q?: string; p_where?: string }; Returns: Json }
      ask_my_work: { Args: Record<PropertyKey, never>; Returns: Json }
      ask_onsite: {
        Args: { p_by?: string; p_from?: string; p_q?: string; p_to?: string }
        Returns: Json
      }
      ask_parts: { Args: { p_low?: boolean; p_q?: string }; Returns: Json }
      ask_receivables: { Args: Record<PropertyKey, never>; Returns: Json }
      ask_repairs: {
        Args: { p_by?: string; p_from?: string; p_q?: string; p_to?: string }
        Returns: Json
      }
      ask_running: { Args: { p_answer: string }; Returns: boolean }
      ask_sales: { Args: { p_from: string; p_to: string }; Returns: Json }
      ask_service: {
        Args: { p_codes?: string[]; p_patterns?: string[]; p_words?: string[] }
        Returns: Json
      }
      ask_stop: {
        Args: { p_answer: string; p_content?: string }
        Returns: boolean
      }
      assign_sale_buyer: { Args: { p: Json }; Returns: Json }
      attach_yanmar_settlement_file: {
        Args: { p_id: string; p_path: string }
        Returns: undefined
      }
      attachment_catalog_match: { Args: { p_model: string }; Returns: string }
      bank_account_balances: {
        Args: { p_on?: string }
        Returns: {
          account_number_masked: string
          balance: number
          bank_balance: number
          bank_balance_at: string
          bank_code: string
          bank_name: string
          book_balance: number
          branch: string
          company_id: string
          company_name: string
          day_in: number
          day_out: number
          diff: number
          entity_type: string
          first_gap_on: string
          gap_count: number
          id: string
          is_active: boolean
          last_synced_at: string
          last_tx_at: string
          nickname: string
          opening_balance: number
          opening_date: string
          pending_in_amount: number
          pending_in_count: number
          pending_out_amount: number
          pending_out_count: number
          sort_order: number
        }[]
      }
      bank_account_labels: {
        Args: Record<PropertyKey, never>
        Returns: {
          company_id: string
          company_name: string
          id: string
          nickname: string
        }[]
      }
      bank_deposit_candidates: { Args: { p_ids: string[] }; Returns: Json }
      bank_deposit_options: { Args: Record<PropertyKey, never>; Returns: Json }
      bank_deposit_payments_of: {
        Args: { p_customer: string; p_deposit: string }
        Returns: Json
      }
      bank_flow_export: {
        Args: { p_from: string; p_to: string }
        Returns: Json
      }
      bank_hidden_payroll: {
        Args: { p_from: string; p_to: string }
        Returns: Json
      }
      bank_near_records: {
        Args: { p_amount?: number; p_name: string; p_tx: string }
        Returns: Json
      }
      bank_outflow_candidates: { Args: { p_ids: string[] }; Returns: Json }
      bank_outflow_options: { Args: Record<PropertyKey, never>; Returns: Json }
      bank_outflow_targets: { Args: { p_tx: string }; Returns: Json }
      bank_party_companies: {
        Args: { p_ids: string[]; p_kind: string }
        Returns: {
          company_ids: string[]
          party_id: string
        }[]
      }
      bill_insurance_repair: { Args: { p: Json }; Returns: Json }
      book_first_service: { Args: { p: Json }; Returns: Json }
      can_delete_diagrams: {
        Args: Record<PropertyKey, never>
        Returns: boolean
      }
      can_manage_diagrams: {
        Args: Record<PropertyKey, never>
        Returns: boolean
      }
      can_manage_purchases: {
        Args: Record<PropertyKey, never>
        Returns: boolean
      }
      can_manage_used: { Args: Record<PropertyKey, never>; Returns: boolean }
      can_see_resident_numbers: {
        Args: Record<PropertyKey, never>
        Returns: boolean
      }
      can_view_price_book: {
        Args: Record<PropertyKey, never>
        Returns: boolean
      }
      can_view_purchases: { Args: Record<PropertyKey, never>; Returns: boolean }
      can_view_sale_costs: {
        Args: Record<PropertyKey, never>
        Returns: boolean
      }
      cancel_hr_move: {
        Args: { p_id: string; p_reason: string }
        Returns: Json
      }
      cancel_leave: { Args: { _id: string }; Returns: undefined }
      cancel_machine_sale: { Args: { p: Json }; Returns: Json }
      cancel_sale_mistake: { Args: { p: Json }; Returns: Json }
      cancel_work_report: { Args: { p_id: string }; Returns: undefined }
      cash_book_summary: {
        Args: { p_from: string; p_to: string }
        Returns: {
          balance: number
          before_balance: number
          branch: string
          imported_at: string
          imported_count: number
          imported_tab: string
          opening_balance: number
          opening_date: string
          period_in: number
          period_out: number
        }[]
      }
      check_cron_secret: {
        Args: { p_name: string; p_secret: string }
        Returns: boolean
      }
      claim_due_digest: {
        Args: { p_skip?: string[]; p_today?: string }
        Returns: {
          lines: Json
          n: number
          overdue: number
          titles: string[]
          today_n: number
          user_id: string
        }[]
      }
      claim_knowledge_pages: {
        Args: { p_document: string; p_limit?: number; p_mode: string }
        Returns: {
          content: string
          id: string
          image_path: string
          page_no: number
        }[]
      }
      claim_loan_alerts: {
        Args: { p_today?: string }
        Returns: {
          account_tail: string
          company_name: string
          days: number
          due: string
          kind: string
          lender: string
          loan_id: string
          loan_kind: string
          nickname: string
          recipients: string[]
          stage: string
        }[]
      }
      claim_vehicle_inspection_alerts: {
        Args: { p_today?: string }
        Returns: {
          days: number
          due: string
          name: string
          plate_number: string
          recipients: string[]
          stage: string
          vehicle_id: string
        }[]
      }
      clear_ledger_period: {
        Args: {
          p_book: string
          p_codes: string[]
          p_from: string
          p_to: string
        }
        Returns: number
      }
      clear_work_answer: {
        Args: { p_date: string; p_employee: string }
        Returns: boolean
      }
      close_company_document: {
        Args: {
          p_id: string
          p_on: string
          p_reason: string
          p_reopen?: boolean
        }
        Returns: Json
      }
      close_hr_account: {
        Args: { p_move: string; p_open?: boolean }
        Returns: Json
      }
      close_safety_session: {
        Args: { p_id: string; p_reopen?: boolean }
        Returns: Json
      }
      close_stock_count: { Args: { p: Json }; Returns: undefined }
      common_parts: { Args: { p_models: string[] }; Returns: Json }
      company_between: { Args: { p_from: string; p_to: string }; Returns: Json }
      company_rules_board: { Args: Record<PropertyKey, never>; Returns: Json }
      company_split: { Args: { p_from: string; p_to: string }; Returns: Json }
      confirm_board_repair: { Args: { p: Json }; Returns: Json }
      confirm_payroll: { Args: { p_rev: number; p_run: string }; Returns: Json }
      confirm_work_month: { Args: { p: Json }; Returns: Json }
      correct_payslip: {
        Args: {
          p_dry?: boolean
          p_lines: Json
          p_pay_date: string
          p_reason: string
          p_slip: string
        }
        Returns: Json
      }
      create_expense_from_tax_invoice: { Args: { p: Json }; Returns: string }
      create_ledger_repair: { Args: { p: Json }; Returns: string }
      create_part_sale: { Args: { _items: Json; _sale: Json }; Returns: string }
      create_purchase: { Args: { p: Json }; Returns: string }
      create_purchase_return: { Args: { p: Json }; Returns: string }
      current_employee_branch: { Args: { _user_id: string }; Returns: string }
      customer_advance_list: { Args: { p_customer?: string }; Returns: Json }
      customer_family: { Args: { p_customer: string }; Returns: Json }
      customer_merge_preview: { Args: { p_ids: string[] }; Returns: Json }
      customer_resident_info: { Args: { p_customer: string }; Returns: Json }
      debt_detail: { Args: { p_customer: string }; Returns: Json }
      debt_list: { Args: Record<PropertyKey, never>; Returns: Json }
      decide_leave: {
        Args: { _approve: boolean; _id: string; _note?: string }
        Returns: undefined
      }
      delete_company_document: {
        Args: { p_id: string; p_reason: string }
        Returns: Json
      }
      delete_customer_advance: { Args: { p_id: string }; Returns: undefined }
      delete_customer_payment: {
        Args: { p_payment: string }
        Returns: undefined
      }
      delete_customer_relation: {
        Args: { p_id: string; p_separate?: boolean }
        Returns: Json
      }
      delete_debt_event: { Args: { p_id: string }; Returns: undefined }
      delete_due_item: { Args: { p_id: string }; Returns: undefined }
      delete_farm_proof: { Args: { p_id: string }; Returns: string }
      delete_insurance_payment: {
        Args: { p_payment: string }
        Returns: undefined
      }
      delete_ledger_lines: { Args: { p: Json }; Returns: Json }
      delete_ledger_slip: { Args: { p_slip: string }; Returns: undefined }
      delete_loan: { Args: { p_id: string }; Returns: undefined }
      delete_loan_event: { Args: { p_id: string }; Returns: undefined }
      delete_machine_trade: { Args: { p: Json }; Returns: Json }
      delete_manual_receivable: { Args: { p_id: string }; Returns: string }
      delete_part_sale: { Args: { _sale_id: string }; Returns: undefined }
      delete_pay_terms: { Args: { p_id: string }; Returns: undefined }
      delete_purchase: { Args: { p_id: string }; Returns: string[] }
      delete_safety_session: {
        Args: { p_id: string; p_reason: string }
        Returns: Json
      }
      delete_stock_count: { Args: { p_id: string }; Returns: undefined }
      delete_tax_task: { Args: { p_id: string }; Returns: undefined }
      delete_yanmar_bill: { Args: { p_id: string }; Returns: undefined }
      delete_yanmar_early_statement: {
        Args: { p_id: string }
        Returns: undefined
      }
      delete_yanmar_file: { Args: { p_id: string }; Returns: undefined }
      delete_yanmar_settlement: { Args: { p_id: string }; Returns: string }
      diagram_book_shelf: { Args: Record<PropertyKey, never>; Returns: Json }
      diagram_list: { Args: { p_since?: string }; Returns: Json }
      diagram_models: {
        Args: Record<PropertyKey, never>
        Returns: {
          figures: number
          machine_type: string
          manufacturer: string
          model_name: string
        }[]
      }
      diagram_storage_report: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      doc_templates_list: { Args: { p_all?: boolean }; Returns: Json }
      documents_home: { Args: Record<PropertyKey, never>; Returns: Json }
      drop_fixed_asset: {
        Args: { p_id: string; p_undo?: boolean }
        Returns: undefined
      }
      due_feed: {
        Args: { p_days?: number }
        Returns: {
          area: string
          days: number
          due_on: string
          source: string
          source_id: string
          title: string
          url: string
        }[]
      }
      due_items_fill: {
        Args: { p_from: string; p_to: string }
        Returns: number
      }
      due_list: { Args: { p_all?: boolean; p_days?: number }; Returns: Json }
      due_rules_list: { Args: Record<PropertyKey, never>; Returns: Json }
      edit_ledger_line: { Args: { p: Json }; Returns: Json }
      edit_payroll: {
        Args: { p: Json; p_rev: number; p_run: string }
        Returns: number
      }
      employee_delete_check: { Args: { p_id: string }; Returns: Json }
      employee_resident_masked: {
        Args: Record<PropertyKey, never>
        Returns: {
          employee_id: string
          masked: string
        }[]
      }
      file_machine: { Args: { p: Json }; Returns: Json }
      fill_diagram_book: {
        Args: { p_edition: string; p_items: Json; p_model?: string }
        Returns: number
      }
      find_diagram_book: {
        Args: { p_pages: Json }
        Returns: {
          file_name: string
          matched: number
          model_name: string
          seen: number
        }[]
      }
      finish_due_digest: {
        Args: {
          p_delivered: number
          p_error?: string
          p_retry?: boolean
          p_user: string
        }
        Returns: number
      }
      fixed_asset_list: { Args: Record<PropertyKey, never>; Returns: Json }
      flow_board: { Args: Record<PropertyKey, never>; Returns: Json }
      flow_cancel: {
        Args: { p_reason: string; p_run: string }
        Returns: undefined
      }
      flow_mark: {
        Args: {
          p_done_on?: string
          p_hash: string
          p_mark?: string
          p_note?: string
          p_run: string
          p_step: string
        }
        Returns: Json
      }
      flow_open: {
        Args: {
          p_company?: string
          p_due?: string
          p_flow: string
          p_subject: string
          p_title: string
        }
        Returns: string
      }
      flow_refresh: { Args: { p_run: string }; Returns: Json }
      flow_state: { Args: { p_run: string }; Returns: Json }
      flow_undo: {
        Args: { p_reason: string; p_run: string; p_step: string }
        Returns: Json
      }
      get_customer_resident: { Args: { p_customer: string }; Returns: string }
      get_employee_resident: { Args: { p_employee: string }; Returns: string }
      get_user_role: {
        Args: { _user_id: string }
        Returns: Database["public"]["Enums"]["app_role"]
      }
      gl_account_list: { Args: Record<PropertyKey, never>; Returns: Json }
      gl_account_save: { Args: { p: Json }; Returns: Json }
      gl_balances: { Args: { p: Json }; Returns: Json }
      gl_book: { Args: { p: Json }; Returns: Json }
      gl_book_history: { Args: { p: Json }; Returns: Json }
      gl_check: { Args: { p_from: string; p_to: string }; Returns: Json }
      gl_list: { Args: { p: Json }; Returns: Json }
      gl_manual_decide: { Args: { p: Json }; Returns: Json }
      gl_manual_delete: { Args: { p: Json }; Returns: Json }
      gl_manual_list: { Args: { p: Json }; Returns: Json }
      gl_manual_save: { Args: { p: Json }; Returns: Json }
      gl_opening_get: { Args: { p_company: string }; Returns: Json }
      gl_opening_save: { Args: { p: Json }; Returns: Json }
      gl_rebuild: {
        Args: { p_all?: boolean; p_max_age_min?: number }
        Returns: Json
      }
      gl_status: { Args: Record<PropertyKey, never>; Returns: Json }
      gl_sums: {
        Args: {
          p_branch?: string
          p_company?: string
          p_from: string
          p_to: string
        }
        Returns: Json
      }
      global_search: {
        Args: { page_offset?: number; page_size?: number; search_query: string }
        Returns: {
          category: string
          id: string
          label: string
          link: string
          sub: string
        }[]
      }
      has_permission: {
        Args: { _permission: string; _user_id: string }
        Returns: boolean
      }
      has_role: {
        Args: {
          _role: Database["public"]["Enums"]["app_role"]
          _user_id: string
        }
        Returns: boolean
      }
      hr_move: { Args: { p_id: string }; Returns: Json }
      hr_papers: { Args: Record<PropertyKey, never>; Returns: Json }
      ignore_bank_deposit: {
        Args: { p_deposit: string; p_note: string }
        Returns: undefined
      }
      ignore_bank_outflow: {
        Args: { p_note: string; p_tx: string }
        Returns: undefined
      }
      ignore_tax_invoice: {
        Args: { p_invoice: string; p_reason: string }
        Returns: undefined
      }
      import_cash_book_entries: {
        Args: {
          p_branch: string
          p_opening_balance: number
          p_opening_date: string
          p_rows: Json
          p_tab: string
        }
        Returns: Json
      }
      import_diagram_page: {
        Args: { p_page: Json; p_spots: Json }
        Returns: string
      }
      insurance_billing_state: { Args: { p_id: string }; Returns: Json }
      inventory_ledger: {
        Args: { p_branch?: string; p_from: string; p_to: string }
        Returns: {
          adj_amt: number
          adj_qty: number
          avg_cost: number
          basis: string
          branch: string
          close_amt: number
          close_qty: number
          in_amt: number
          in_qty: number
          mach_amt: number
          mach_qty: number
          move_amt: number
          move_qty: number
          open_amt: number
          open_qty: number
          out_amt: number
          out_qty: number
          part_code: string
          part_name: string
          reval_amt: number
        }[]
      }
      inventory_moves_status: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      inventory_part_moves: {
        Args: { p_code: string; p_from: string; p_to: string }
        Returns: {
          actor_name: string
          amount: number
          at: string
          avg_after: number
          branch: string
          cost: number
          grp: string
          id: number
          kind: string
          move_date: string
          op: string
          part_name: string
          qty: number
          qty_after: number
          reason: string
          ref_id: string
          ref_type: string
        }[]
      }
      is_chat_room_member: {
        Args: { _room_id: string; _user_id: string }
        Returns: boolean
      }
      is_staff: { Args: { _user_id: string }; Returns: boolean }
      issue_payslips: {
        Args: { p_how?: string; p_run: string; p_slips?: string[] }
        Returns: Json
      }
      knowledge_library: {
        Args: Record<PropertyKey, never>
        Returns: {
          chunk_count: number
          cover_path: string
          created_at: string
          error_message: string
          file_path: string
          file_size: number
          format: string
          id: string
          made_from: string[]
          mime_type: string
          page_count: number
          pages_failed: number
          pages_todo: number
          pages_unindexed: number
          pages_up: number
          refused: boolean
          source_name: string
          status: string
          title: string
          uploaded_by: string
        }[]
      }
      kr_is_holiday: { Args: { _d: string }; Returns: boolean }
      leave_calendar: {
        Args: { _from: string; _to: string }
        Returns: {
          days: number
          employee_id: string
          end_date: string
          id: string
          kind: string
          name: string
          start_date: string
          status: string
          team: string
        }[]
      }
      leave_days: {
        Args: { _end: string; _kind: string; _start: string }
        Returns: number
      }
      ledger_mj_overlaps: {
        Args: { p_days?: number; p_include_dismissed?: boolean }
        Returns: {
          amount: number
          app_date: string
          app_names: string
          customer_id: string
          customer_name: string
          dismissed: boolean
          match_kind: string
          mj_date: string
          mj_names: string
          origin_id: string
          origin_type: string
        }[]
      }
      ledger_post_history: {
        Args: { p_id: string; p_refresh?: boolean }
        Returns: undefined
      }
      ledger_post_insurance: {
        Args: { p_id: string; p_refresh?: boolean }
        Returns: undefined
      }
      ledger_post_part_sale: {
        Args: { p_id: string; p_refresh?: boolean }
        Returns: undefined
      }
      ledger_post_payment: { Args: { p_id: string }; Returns: undefined }
      ledger_post_repair: {
        Args: { p_follow?: boolean; p_id: string; p_refresh?: boolean }
        Returns: undefined
      }
      ledger_switch_date: { Args: Record<PropertyKey, never>; Returns: string }
      ledger_switch_preview: { Args: { p_date: string }; Returns: Json }
      link_tax_invoice_to_expense: {
        Args: { p_expense: string; p_force?: boolean; p_invoice: string }
        Returns: Json
      }
      link_tax_invoice_to_purchase: {
        Args: {
          p_amount?: number
          p_force?: boolean
          p_invoice: string
          p_purchase: string
        }
        Returns: Json
      }
      link_tax_invoice_to_purchases: {
        Args: { p_force?: boolean; p_invoice: string; p_purchases: string[] }
        Returns: Json
      }
      link_trade_in: { Args: { p: Json }; Returns: Json }
      list_chat_staff: {
        Args: Record<PropertyKey, never>
        Returns: {
          branch: string
          display_name: string
          role: Database["public"]["Enums"]["app_role"]
          team: string
          user_id: string
        }[]
      }
      loan_maturity_stage: {
        Args: { p_due: string; p_today: string }
        Returns: string
      }
      loan_next_interest: {
        Args: {
          p_cycle: number
          p_day: number
          p_start: string
          p_today: string
        }
        Returns: string
      }
      log_payroll_export: {
        Args: { p_run: string; p_what: string }
        Returns: undefined
      }
      machine_filing_list: { Args: Record<PropertyKey, never>; Returns: Json }
      machine_filing_missing: { Args: { p_days?: number }; Returns: Json }
      machine_kind_for: {
        Args: { p_class: string; p_model?: string }
        Returns: string
      }
      machine_sale_profits: {
        Args: { p_from: string; p_to: string }
        Returns: {
          buyer_id: string
          buyer_name: string
          classification: string
          costs_updated_at: string
          entry_date: string
          has_costs: boolean
          history_id: string
          labor_cost: number
          machine_id: string
          machine_type: string
          manufacturer: string
          memo: string
          model_name: string
          other_cost: number
          parts_cost: number
          purchase_cost: number
          purchase_hint: number
          repair_count: number
          repair_labor: number
          repair_parts: number
          sale_date: string
          sale_price: number
          serial_number: string
          source: string
          transport_cost: number
        }[]
      }
      machine_stock_costs: {
        Args: Record<PropertyKey, never>
        Returns: {
          asking_price: number
          classification: string
          costs_updated_at: string
          entry_date: string
          has_costs: boolean
          labor_cost: number
          listing_status: string
          machine_id: string
          machine_type: string
          manufacturer: string
          memo: string
          model_name: string
          other_cost: number
          parts_cost: number
          purchase_cost: number
          purchase_hint: number
          repair_count: number
          repair_labor: number
          repair_parts: number
          serial_number: string
          transport_cost: number
        }[]
      }
      management_overview: { Args: Record<PropertyKey, never>; Returns: Json }
      mark_payroll_paid: {
        Args: {
          p_method?: string
          p_on: string
          p_run: string
          p_slips: string[]
        }
        Returns: number
      }
      match_knowledge_chunks: {
        Args: { match_count?: number; query_embedding: string }
        Returns: {
          chunk_id: string
          content: string
          document_id: string
          document_title: string
          similarity: number
        }[]
      }
      match_knowledge_pages: {
        Args: { match_count?: number; query_embedding: string }
        Returns: {
          content: string
          document_id: string
          document_title: string
          page_no: number
          similarity: number
        }[]
      }
      merge_customers: {
        Args: { p_dst: string; p_reason?: string; p_src: string }
        Returns: Json
      }
      merge_customers_named: { Args: { p: Json }; Returns: Json }
      merge_machines: { Args: { p: Json }; Returns: Json }
      merge_machines_preview: {
        Args: { p_dst: string; p_src: string }
        Returns: Json
      }
      mj_balances_before: {
        Args: { p_customer?: string; p_date: string }
        Returns: {
          balance: number
          customer_id: string
        }[]
      }
      mj_receivables: {
        Args: Record<PropertyKey, never>
        Returns: {
          balance: number
          customer_id: string
          last_date: string
          last_payment: string
          legacy_codes: string
        }[]
      }
      mount_machine: { Args: { p_host: string; p_unit: string }; Returns: Json }
      mount_stock_attachment: {
        Args: { p_host: string; p_unit: string }
        Returns: Json
      }
      move_due_item: {
        Args: { p_id: string; p_to: string; p_why?: string }
        Returns: Json
      }
      move_ledger_lines: { Args: { p: Json }; Returns: Json }
      move_machine_trade: { Args: { p: Json }; Returns: Json }
      move_operation_to_onsite: {
        Args: { p_branch: string; p_row_index: number; p_visit: Json }
        Returns: {
          address: string | null
          branch: string | null
          category: string | null
          completed_on: string | null
          created_at: string
          created_by: string | null
          customer_id: string | null
          customer_name: string
          detail: string | null
          geocoded_address: string | null
          id: string
          lat: number | null
          lng: number | null
          machine: string | null
          model: string | null
          no_repair_reason: string | null
          phone: string | null
          priority: string | null
          repair_id: string | null
          requested: string | null
          scheduled_on: string | null
          sheet_raw: Json | null
          sheet_row: number | null
          status: string
          technician: string | null
          updated_at: string
          updated_by: string | null
        }
        SetofOptions: {
          from: "*"
          to: "onsite_visits"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      move_promise: { Args: { p: Json }; Returns: Json }
      my_docs: { Args: Record<PropertyKey, never>; Returns: Json }
      my_employee_name: { Args: Record<PropertyKey, never>; Returns: string }
      my_fingerprint: { Args: { p_from: string; p_to: string }; Returns: Json }
      my_flows: { Args: Record<PropertyKey, never>; Returns: Json }
      my_payslip: { Args: { p_slip: string }; Returns: Json }
      my_payslips: { Args: Record<PropertyKey, never>; Returns: Json }
      my_work_month: { Args: { p_month: string }; Returns: Json }
      next_quote_number: { Args: Record<PropertyKey, never>; Returns: string }
      norm_model: { Args: { p: string }; Returns: string }
      open_company_document: { Args: { p_id: string }; Returns: Json }
      operation_log: {
        Args: { p_action?: string; p_before?: string; p_limit?: number }
        Returns: {
          action: string
          at: string
          branch: string
          changed: Json
          customer_name: string
          id: number
          machine: string
          model: string
          moved_to_onsite: boolean
          row_alive: boolean
          row_id: string
          status_label: string
          user_id: string
        }[]
      }
      outside_sales: { Args: { p_from?: string; p_to?: string }; Returns: Json }
      payroll_access: { Args: Record<PropertyKey, never>; Returns: string }
      payroll_month: {
        Args: { p_company: string; p_month: string }
        Returns: Json
      }
      payroll_months: { Args: Record<PropertyKey, never>; Returns: Json }
      payroll_setup: { Args: Record<PropertyKey, never>; Returns: Json }
      payroll_totals: {
        Args: { p_from: string; p_to: string }
        Returns: {
          branch: string
          co_insurance: number
          company_id: string
          confirmed_at: string
          emp_insurance: number
          gross: number
          headcount: number
          income_tax: number
          local_tax: number
          net: number
          nontax: number
          other_deduct: number
          pay_date: string
          pay_month: string
          payroll_run_id: string
        }[]
      }
      payroll_transfer_list: { Args: { p_run: string }; Returns: Json }
      payroll_viewer_list: { Args: Record<PropertyKey, never>; Returns: Json }
      payslip_view: { Args: { p_slip: string }; Returns: Json }
      photo_mark_counts: { Args: Record<PropertyKey, never>; Returns: Json }
      photo_match_progress: { Args: { p_diagram: string }; Returns: Json }
      post_ledger_slip: { Args: { p: Json }; Returns: string }
      prepare_payroll: {
        Args: {
          p_basis?: string
          p_company: string
          p_month: string
          p_pay_date?: string
        }
        Returns: string
      }
      privacy_home: { Args: Record<PropertyKey, never>; Returns: Json }
      privacy_list: { Args: { p_item: string }; Returns: Json }
      privacy_purge: {
        Args: {
          p_count: number
          p_ids: string[]
          p_item: string
          p_reason: string
        }
        Returns: Json
      }
      prune_locations: {
        Args: { p_days?: number; p_dry?: boolean }
        Returns: Json
      }
      purge_diagram: { Args: { p_trash: string }; Returns: string }
      push_vapid_private: { Args: Record<PropertyKey, never>; Returns: string }
      recall_payslips: {
        Args: { p_reason: string; p_run: string }
        Returns: number
      }
      receive_part_receipt: {
        Args: { _items: Json; _receipt_id: string }
        Returns: Json
      }
      record_bank_sms: { Args: { p: Json }; Returns: Json }
      record_customer_payment: { Args: { p: Json }; Returns: Json }
      record_insurance_payment: { Args: { p: Json }; Returns: Json }
      record_sale_payment: { Args: { p: Json }; Returns: string }
      refresh_all_customer_accounts: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      refund_customer_advance: { Args: { p: Json }; Returns: string }
      register_fcm_token: {
        Args: { _token: string; _topics?: string[]; _user_agent?: string }
        Returns: string
      }
      register_push_subscription: {
        Args: {
          _auth: string
          _endpoint: string
          _p256dh: string
          _topics?: string[]
          _user_agent?: string
        }
        Returns: string
      }
      remove_excluded_bank_account: {
        Args: { p_id: string }
        Returns: undefined
      }
      reopen_payroll: {
        Args: { p_reason: string; p_run: string }
        Returns: undefined
      }
      reopen_stock_count: { Args: { p_id: string }; Returns: undefined }
      reopen_work_month: {
        Args: { p_month: string; p_reason: string }
        Returns: undefined
      }
      repair_settlement: { Args: { p_repair: string }; Returns: Json }
      replace_insurance_estimate_items: {
        Args: { _items: Json; _repair_id: string }
        Returns: number
      }
      report_work_day: {
        Args: {
          p_date: string
          p_in?: number
          p_message: string
          p_out?: number
        }
        Returns: string
      }
      request_leave: {
        Args: {
          _employee_id?: string
          _end: string
          _kind: string
          _reason?: string
          _start: string
        }
        Returns: string
      }
      restore_deleted: { Args: { p_tx: number }; Returns: Json }
      restore_diagram: { Args: { p_trash: string }; Returns: string }
      restore_last_deleted: {
        Args: { p_row_id: string; p_table: string }
        Returns: Json
      }
      restore_operation_row: {
        Args: { p_log_id: number; p_row_index: number }
        Returns: {
          address: string | null
          branch: string
          buyer_customer_id: string | null
          contact_note: string | null
          contacted: string | null
          created_at: string
          created_by: string | null
          customer_name: string | null
          diagnosis: string | null
          dispatch_date: string | null
          entry_date: string | null
          general_work: boolean
          id: string
          insurance_repair_id: string | null
          insurance_work: boolean
          is_completed: boolean
          location: string | null
          machine: string | null
          machine_hours: number | null
          machine_id: string | null
          model: string | null
          notes: string | null
          phone: string | null
          plan_on: string | null
          prep_checks: Json | null
          priority: string
          promised_on: string | null
          quote_amount: number | null
          quote_consent: string | null
          quote_consent_at: string | null
          quote_consent_by: string | null
          quote_consent_how: string | null
          repair_done_date: string | null
          repair_start_date: string | null
          requirements: string | null
          row_index: number
          serial_number: string | null
          source_tab: string
          status_label: string | null
          technician: string | null
          told_at: string | null
          told_by: string | null
          told_what: string | null
          updated_at: string
          updated_by: string | null
          waiting_for: string | null
          work_kind: string | null
          writer: string | null
        }
        SetofOptions: {
          from: "*"
          to: "operation_rows"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      reveal_pay_account: { Args: { p_employee: string }; Returns: string }
      revert_bank_deposit: { Args: { _deposit_id: string }; Returns: undefined }
      revert_bank_outflow: { Args: { p_tx: string }; Returns: undefined }
      safety_home: { Args: { p_year?: number }; Returns: Json }
      safety_session: { Args: { p_id: string }; Returns: Json }
      sale_closing: { Args: { p_history: string }; Returns: Json }
      save_bank_account: { Args: { p: Json }; Returns: string }
      save_board_job: { Args: { p: Json; p_row: string }; Returns: Json }
      save_company_document: { Args: { p: Json }; Returns: Json }
      save_company_rules: { Args: { p: Json }; Returns: number }
      save_customer_relation: { Args: { p: Json }; Returns: Json }
      save_debt_event: { Args: { p: Json }; Returns: string }
      save_doc_template: { Args: { p: Json }; Returns: Json }
      save_due_item: { Args: { p: Json }; Returns: Json }
      save_farm_proof: { Args: { p: Json }; Returns: string }
      save_fixed_asset: { Args: { p: Json }; Returns: string }
      save_insurance_repair: { Args: { p: Json }; Returns: string }
      save_loan: { Args: { p: Json }; Returns: string }
      save_machine_quote: { Args: { p: Json }; Returns: Json }
      save_part_hold: { Args: { p: Json }; Returns: Json }
      save_part_order: { Args: { p: Json }; Returns: Json }
      save_part_sale: { Args: { p: Json }; Returns: Json }
      save_parts_quote: {
        Args: { p_items: Json; p_quote: Json }
        Returns: string
      }
      save_pay_account: {
        Args: {
          p_bank: string
          p_employee: string
          p_holder: string
          p_number: string
        }
        Returns: string
      }
      save_pay_item: { Args: { p: Json }; Returns: undefined }
      save_pay_terms: { Args: { p: Json }; Returns: string }
      save_payroll_compare: {
        Args: { p_fill_tax?: boolean; p_rows: Json; p_run: string }
        Returns: number
      }
      save_payroll_rate: { Args: { p: Json }; Returns: string }
      save_payroll_remit: { Args: { p: Json }; Returns: undefined }
      save_payroll_settings: { Args: { p: Json }; Returns: undefined }
      save_prep_items: { Args: { p_items: Json; p_row: string }; Returns: Json }
      save_privacy_processor: { Args: { p: Json }; Returns: Json }
      save_receipt_expenses: { Args: { p: Json }; Returns: Json }
      save_repair: { Args: { p: Json }; Returns: Json }
      save_repair_template: { Args: { p: Json }; Returns: Json }
      save_safety_session: { Args: { p: Json }; Returns: Json }
      save_sale_closing: { Args: { p: Json }; Returns: Json }
      save_signed_doc: { Args: { p: Json }; Returns: Json }
      save_stock_count: { Args: { p: Json }; Returns: Json }
      save_tax_profile: { Args: { p: Json }; Returns: undefined }
      save_tax_task: { Args: { p: Json }; Returns: string }
      save_work_answers: { Args: { p: Json }; Returns: number }
      save_work_rule: { Args: { p: Json }; Returns: string }
      save_yanmar_bill: { Args: { p: Json }; Returns: string }
      save_yanmar_early_statement: { Args: { p: Json }; Returns: string }
      save_yanmar_settlement: { Args: { p: Json }; Returns: string }
      save_yanmar_warehouse_code: {
        Args: { p_branch: string; p_code: string }
        Returns: undefined
      }
      save_zero_rate_rule: { Args: { p: Json }; Returns: number }
      search_book_parts: {
        Args: { p_models: string[]; p_term: string }
        Returns: Json
      }
      search_diagram_parts: {
        Args: { query: string; result_limit?: number }
        Returns: {
          diagram_id: string
          match_count: number
          part_codes: string[]
        }[]
      }
      search_knowledge_pages: {
        Args: { p_document?: string; p_limit?: number; p_q: string }
        Returns: {
          document_id: string
          page_no: number
          snippet: string
          thumb_path: string
          title: string
          total: number
        }[]
      }
      search_normalize: { Args: { value: string }; Returns: string }
      sell_machine: { Args: { p: Json }; Returns: Json }
      sell_machine_with_advance: { Args: { p: Json }; Returns: Json }
      send_payslip_question: {
        Args: { p_question: string; p_slip: string }
        Returns: undefined
      }
      set_accounting_close: {
        Args: { p_note?: string; p_through: string }
        Returns: Json
      }
      set_company_pick: { Args: { p: Json }; Returns: number }
      set_customer_bill_to: {
        Args: { p_bill_to: string; p_customer: string }
        Returns: Json
      }
      set_customer_resident: {
        Args: { p_customer: string; p_value: string }
        Returns: string
      }
      set_due_digest: { Args: { p_on: boolean }; Returns: boolean }
      set_due_rule: {
        Args: {
          p_audience?: string
          p_key: string
          p_notify_days?: number
          p_on: boolean
        }
        Returns: Json
      }
      set_due_status: {
        Args: { p_id: string; p_note?: string; p_on?: string; p_status: string }
        Returns: Json
      }
      set_employee_resident: {
        Args: { p_employee: string; p_value: string }
        Returns: string
      }
      set_expense_proof: { Args: { p: Json }; Returns: number }
      set_filing_rule: {
        Args: { p_kind: string; p_who: string }
        Returns: undefined
      }
      set_fingerprint_name: {
        Args: {
          p_branch: string
          p_employee: string
          p_ignore?: boolean
          p_name: string
        }
        Returns: undefined
      }
      set_hr_task: {
        Args: {
          p_done_on?: string
          p_id: string
          p_note?: string
          p_status: string
        }
        Returns: Json
      }
      set_ledger_switch_date: { Args: { p_date: string }; Returns: Json }
      set_machine_sale_costs: { Args: { p: Json }; Returns: string }
      set_machine_sale_date: {
        Args: { p_date: string; p_history: string }
        Returns: Json
      }
      set_machine_storage_location: {
        Args: { p_location: string; p_machine_id: string }
        Returns: string
      }
      set_overtime_payout_paid: { Args: { p: Json }; Returns: Json }
      set_payroll_skip: {
        Args: { p_employee: string; p_reason: string }
        Returns: undefined
      }
      set_payroll_viewer: {
        Args: { p_level: string; p_user: string }
        Returns: Json
      }
      set_prep_check: {
        Args: { p_done: boolean; p_key: string; p_row: string }
        Returns: Json
      }
      set_privacy_item: {
        Args: { p_by: string; p_days: number; p_key: string }
        Returns: Json
      }
      set_purchase_vat_mode: {
        Args: { p_id: string; p_mode: string }
        Returns: Json
      }
      set_resident_purpose: {
        Args: { p_customer: string; p_purpose: string }
        Returns: Json
      }
      set_safety_target: {
        Args: {
          p_active: boolean
          p_by: string
          p_key: string
          p_minutes: number
          p_on: string
        }
        Returns: Json
      }
      set_tax_invoice_customer: {
        Args: { p_customer: string; p_invoice: string }
        Returns: undefined
      }
      set_tax_invoice_customers: { Args: { p_rows: Json }; Returns: number }
      set_user_role: {
        Args: { p_permissions?: string[]; p_role: string; p_user: string }
        Returns: undefined
      }
      set_vat_diff_reason: { Args: { p: Json }; Returns: undefined }
      set_work_skip: {
        Args: { p_employee: string; p_reason: string }
        Returns: undefined
      }
      set_yanmar_bill_settled: {
        Args: { p_id: string; p_note?: string; p_on: string }
        Returns: undefined
      }
      settle_bank_deposit: { Args: { p: Json }; Returns: Json }
      sign_doc: { Args: { p: Json }; Returns: Json }
      sign_overtime_payout: { Args: { p: Json }; Returns: Json }
      sign_safety: {
        Args: { p_employee: string; p_session: string; p_signature: string }
        Returns: Json
      }
      signed_doc: { Args: { p_id: string }; Returns: Json }
      signed_docs_list: { Args: { p?: Json }; Returns: Json }
      staff_directory: {
        Args: Record<PropertyKey, never>
        Returns: {
          branch: string
          id: string
          is_admin: boolean
          name: string
          team: string
          user_id: string
        }[]
      }
      staff_push_status: {
        Args: Record<PropertyKey, never>
        Returns: {
          branch: string
          devices: number
          last_error: string
          last_error_at: string
          last_success_at: string
          name: string
          team: string
          user_id: string
          working: number
        }[]
      }
      start_board_check: { Args: { p_row: string }; Returns: Json }
      start_hr_move: { Args: { p: Json }; Returns: Json }
      stock_count_board: { Args: Record<PropertyKey, never>; Returns: Json }
      stock_count_load: {
        Args: { p_id: string; p_since?: string }
        Returns: Json
      }
      stock_count_lookup: {
        Args: { p_branch: string; p_code: string }
        Returns: Json
      }
      stock_count_result: { Args: { p_id: string }; Returns: Json }
      stock_count_save: { Args: { p: Json }; Returns: Json }
      stock_count_undo: {
        Args: { p_count: string; p_key: string }
        Returns: Json
      }
      sync_mj_receivables: { Args: { p: Json }; Returns: Json }
      sync_tax_vendors: { Args: { p_rows: Json }; Returns: Json }
      tax_calendar: { Args: { p_from: string; p_to: string }; Returns: Json }
      tax_cash_match: { Args: { p_from: string; p_to: string }; Returns: Json }
      tax_customer_hints: {
        Args: { p_from: string; p_to: string }
        Returns: Json
      }
      tax_package_list: { Args: Record<PropertyKey, never>; Returns: Json }
      tax_package_make: { Args: { p: Json }; Returns: Json }
      tax_package_note: { Args: { p: Json }; Returns: Json }
      tax_package_sent: { Args: { p: Json }; Returns: Json }
      tax_sales_compare: {
        Args: { p_from: string; p_to: string }
        Returns: Json
      }
      trade_in_machine: { Args: { p: Json }; Returns: string }
      trade_link_options: { Args: { p_customer: string }; Returns: Json }
      transfer_parts: {
        Args: {
          _by_name?: string
          _from: string
          _items: Json
          _memo?: string
          _to: string
        }
        Returns: string
      }
      trash_diagram: { Args: { p_id: string }; Returns: string }
      trash_groups: {
        Args: { p_before?: string; p_kind?: string; p_limit?: number }
        Returns: {
          blocked: string
          deleted_at: string
          deleted_by: string
          kind: string
          legacy: boolean
          others: Json
          restored_at: string
          restored_by: string
          root_count: number
          roots: Json
          total: number
          tx: number
        }[]
      }
      unbill_insurance_repair: { Args: { p_id: string }; Returns: Json }
      undo_advance_refund: { Args: { p_id: string }; Returns: undefined }
      undo_ledger_delete: { Args: { p_id: string }; Returns: Json }
      undo_ledger_move: { Args: { p_move: string }; Returns: Json }
      unignore_tax_invoice: { Args: { p_invoice: string }; Returns: undefined }
      unlink_tax_invoice_link: { Args: { p_link: string }; Returns: Json }
      unlink_yanmar_settlement_unit: {
        Args: { p_machine: string }
        Returns: Json
      }
      unmark_payroll_paid: {
        Args: { p_reason: string; p_run: string; p_slips: string[] }
        Returns: number
      }
      unmount_machine: { Args: { p_unit: string }; Returns: Json }
      unmount_stock_attachment: {
        Args: { p_attachment: string }
        Returns: string
      }
      upsert_bank_transactions: {
        Args: {
          p_account: string
          p_file?: string
          p_rows: Json
          p_source?: string
        }
        Returns: Json
      }
      upsert_hometax_invoices: { Args: { p_rows: Json }; Returns: Json }
      use_customer_advance: { Args: { p: Json }; Returns: Json }
      vat_detail: { Args: { p_company: string; p_key: string }; Returns: Json }
      vat_ready: { Args: { p_company: string; p_key: string }; Returns: Json }
      vat_summary: { Args: { p_from: string; p_to: string }; Returns: Json }
      vehicle_inspection_stage: {
        Args: { p_due: string; p_today: string }
        Returns: string
      }
      vendor_balances: {
        Args: Record<PropertyKey, never>
        Returns: {
          balance: number
          last_paid: string
          last_purchase: string
          paid: number
          purchased: number
          statement_balance: number
          statement_date: string
          vendor_id: string
        }[]
      }
      void_signed_doc: {
        Args: { p_id: string; p_reason: string }
        Returns: Json
      }
      work_month_list: { Args: Record<PropertyKey, never>; Returns: Json }
      work_month_source: { Args: { p_month: string }; Returns: Json }
      work_rule_list: { Args: Record<PropertyKey, never>; Returns: Json }
      yanmar_direct_payments: {
        Args: { p_from: string; p_to: string }
        Returns: {
          amount: number
          customer_id: string
          customer_name: string
          method: string
          paid_date: string
        }[]
      }
      yanmar_file_get: { Args: { p_id: string }; Returns: Json }
      yanmar_file_make: { Args: { p: Json }; Returns: Json }
      yanmar_file_rows: { Args: { p_count: string }; Returns: Json }
      yanmar_file_uploaded: {
        Args: { p_done: boolean; p_id: string }
        Returns: undefined
      }
      zero_rate_sales: {
        Args: { p_company: string; p_from: string; p_to: string }
        Returns: Json
      }
    }
    Enums: {
      app_role: "admin" | "employee" | "customer"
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
    Enums: {
      app_role: ["admin", "employee", "customer"],
    },
  },
} as const
