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
          notes: string | null
          vehicle_id: string
        }
        Insert: {
          cost?: number | null
          created_at?: string
          date: string
          id?: string
          maintenance_type: string
          mileage?: number | null
          notes?: string | null
          vehicle_id: string
        }
        Update: {
          cost?: number | null
          created_at?: string
          date?: string
          id?: string
          maintenance_type?: string
          mileage?: number | null
          notes?: string | null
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
          name: string
          notes: string | null
          plate_number: string | null
          purchase_date: string | null
          purchase_price: number | null
          status: string
        }
        Insert: {
          created_at?: string
          current_mileage?: number | null
          id?: string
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
      bank_deposits: {
        Row: {
          allocations: Json
          amount: number
          balance: number | null
          bank: string
          created_at: string
          customer_id: string | null
          decided_at: string | null
          decided_by: string | null
          dedupe_key: string
          deposited_at: string
          depositor_name: string | null
          id: string
          note: string | null
          raw_text: string
          source: string
          status: string
          unallocated_amount: number
        }
        Insert: {
          allocations?: Json
          amount: number
          balance?: number | null
          bank?: string
          created_at?: string
          customer_id?: string | null
          decided_at?: string | null
          decided_by?: string | null
          dedupe_key: string
          deposited_at: string
          depositor_name?: string | null
          id?: string
          note?: string | null
          raw_text: string
          source?: string
          status?: string
          unallocated_amount?: number
        }
        Update: {
          allocations?: Json
          amount?: number
          balance?: number | null
          bank?: string
          created_at?: string
          customer_id?: string | null
          decided_at?: string | null
          decided_by?: string | null
          dedupe_key?: string
          deposited_at?: string
          depositor_name?: string | null
          id?: string
          note?: string | null
          raw_text?: string
          source?: string
          status?: string
          unallocated_amount?: number
        }
        Relationships: [
          {
            foreignKeyName: "bank_deposits_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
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
          business_number: string | null
          ceo_name: string | null
          company_name: string
          created_at: string
          fax: string | null
          id: string
          is_default: boolean
          phone: string | null
          sort_order: number
          stamp_url: string | null
          updated_at: string
        }
        Insert: {
          address?: string | null
          business_number?: string | null
          ceo_name?: string | null
          company_name: string
          created_at?: string
          fax?: string | null
          id?: string
          is_default?: boolean
          phone?: string | null
          sort_order?: number
          stamp_url?: string | null
          updated_at?: string
        }
        Update: {
          address?: string | null
          business_number?: string | null
          ceo_name?: string | null
          company_name?: string
          created_at?: string
          fax?: string | null
          id?: string
          is_default?: boolean
          phone?: string | null
          sort_order?: number
          stamp_url?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      customer_drive_links: {
        Row: {
          created_at: string | null
          customer_id: string
          id: string
          label: string
          url: string
        }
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
      customer_legacy_codes: {
        Row: {
          book: string
          code: string
          created_at: string
          customer_id: string
          legacy_name: string | null
        }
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
          moved: Json
          reason: string | null
          src_id: string
          src_row: Json
        }
        Insert: {
          created_at?: string
          dst_id: string
          id?: string
          merged_by?: string | null
          moved: Json
          reason?: string | null
          src_id: string
          src_row: Json
        }
        Update: {
          created_at?: string
          dst_id?: string
          id?: string
          merged_by?: string | null
          moved?: Json
          reason?: string | null
          src_id?: string
          src_row?: Json
        }
        Relationships: []
      }
      customers: {
        Row: {
          address: string | null
          address_detail: string | null
          branch: string | null
          business_number: string | null
          email: string | null
          phone2: string | null
          zip_code: string | null
          created_at: string
          grade: string | null
          id: string
          legacy_code: string | null
          name: string
          notes: string | null
          phone: string
          search_vec: unknown
          updated_at: string
          updated_by: string | null
          user_id: string | null
        }
        Insert: {
          address?: string | null
          address_detail?: string | null
          branch?: string | null
          business_number?: string | null
          email?: string | null
          phone2?: string | null
          zip_code?: string | null
          created_at?: string
          grade?: string | null
          id?: string
          legacy_code?: string | null
          name: string
          notes?: string | null
          phone: string
          search_vec?: unknown
          updated_at?: string
          updated_by?: string | null
          user_id?: string | null
        }
        Update: {
          address?: string | null
          address_detail?: string | null
          branch?: string | null
          business_number?: string | null
          email?: string | null
          phone2?: string | null
          zip_code?: string | null
          created_at?: string
          grade?: string | null
          id?: string
          legacy_code?: string | null
          name?: string
          notes?: string | null
          phone?: string
          search_vec?: unknown
          updated_at?: string
          updated_by?: string | null
          user_id?: string | null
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
      diagram_hotspots: {
        Row: {
          callout_no: string | null
          created_at: string
          diagram_id: string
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
        Insert: {
          callout_no?: string | null
          created_at?: string
          diagram_id: string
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
      diagrams: {
        Row: {
          created_at: string
          created_by: string | null
          id: string
          image_path: string
          kind: string
          machine_type: string | null
          manufacturer: string
          model_name: string | null
          notes: string | null
          sort_order: number
          title: string
          updated_at: string
          updated_by: string | null
        }
        Insert: {
          created_at?: string
          created_by?: string | null
          id?: string
          image_path: string
          kind?: string
          machine_type?: string | null
          manufacturer?: string
          model_name?: string | null
          notes?: string | null
          sort_order?: number
          title: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          created_at?: string
          created_by?: string | null
          id?: string
          image_path?: string
          kind?: string
          machine_type?: string | null
          manufacturer?: string
          model_name?: string | null
          notes?: string | null
          sort_order?: number
          title?: string
          updated_at?: string
          updated_by?: string | null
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
      employee_permissions: {
        Row: {
          employee_id: string
          id: string
          is_allowed: boolean
          permission_key: string
        }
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
      employees: {
        Row: {
          address: string | null
          created_at: string | null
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
        Insert: {
          address?: string | null
          created_at?: string | null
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
          created_at?: string | null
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
        Relationships: []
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
          recovery: string | null
          remedy: string | null
          series: string
          sort_order: number
          source: string
          source_url: string | null
          symptom: string | null
          updated_at: string
        }
        Insert: {
          cause?: string | null
          code: string
          controller?: string | null
          created_at?: string
          id?: string
          machine_types?: string[]
          part?: string | null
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
      expenses: {
        Row: {
          amount: number
          branch: string | null
          business_number: string | null
          category: string
          created_at: string
          created_by: string | null
          description: string
          expense_date: string
          id: string
          notes: string | null
          payment_method: string | null
          quantity: number | null
          receipt_group: string | null
          receipt_path: string | null
          source: string
          unit_price: number | null
          updated_at: string
          vat: number | null
          vendor: string | null
        }
        Insert: {
          amount?: number
          branch?: string | null
          business_number?: string | null
          category?: string
          created_at?: string
          created_by?: string | null
          description?: string
          expense_date?: string
          id?: string
          notes?: string | null
          payment_method?: string | null
          quantity?: number | null
          receipt_group?: string | null
          receipt_path?: string | null
          source?: string
          unit_price?: number | null
          updated_at?: string
          vat?: number | null
          vendor?: string | null
        }
        Update: {
          amount?: number
          branch?: string | null
          business_number?: string | null
          category?: string
          created_at?: string
          created_by?: string | null
          description?: string
          expense_date?: string
          id?: string
          notes?: string | null
          payment_method?: string | null
          quantity?: number | null
          receipt_group?: string | null
          receipt_path?: string | null
          source?: string
          unit_price?: number | null
          updated_at?: string
          vat?: number | null
          vendor?: string | null
        }
        Relationships: []
      }
      finance_payments: {
        Row: {
          amount: number
          created_at: string
          created_by: string | null
          finance_id: string
          id: string
          method: string | null
          notes: string | null
          paid_date: string
        }
        Insert: {
          amount: number
          created_at?: string
          created_by?: string | null
          finance_id: string
          id?: string
          method?: string | null
          notes?: string | null
          paid_date?: string
        }
        Update: {
          amount?: number
          created_at?: string
          created_by?: string | null
          finance_id?: string
          id?: string
          method?: string | null
          notes?: string | null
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
          notes: string | null
          paid_amount: number
          paid_date: string | null
          record_type: string
          source_id: string | null
          source_type: string
          updated_at: string
          updated_by: string | null
        }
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
          name: string
          notes: string | null
          phone: string | null
          updated_at: string
          updated_by: string | null
        }
        Insert: {
          address?: string | null
          contact_person?: string | null
          created_at?: string
          email?: string | null
          fax?: string | null
          id?: string
          is_active?: boolean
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
          name?: string
          notes?: string | null
          phone?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: []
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
          notes: string | null
          paid_amount: number | null
          paid_at: string | null
          quote_id: string | null
          repair_done_at: string | null
          repair_started_at: string | null
          status: string
          technician: string | null
          updated_at: string
          updated_by: string | null
        }
        Insert: {
          accident_date?: string | null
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
          notes?: string | null
          paid_amount?: number | null
          paid_at?: string | null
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
          notes?: string | null
          paid_amount?: number | null
          paid_at?: string | null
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
          purchase_price: number | null
          quantity: number | null
          sales_price: number | null
          updated_at: string
          updated_by: string | null
        }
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
          created_at: string
          error_message: string | null
          file_path: string
          file_size: number | null
          id: string
          mime_type: string | null
          processed_segments: number | null
          status: string
          title: string
          total_segments: number | null
          updated_at: string
          uploaded_by: string | null
        }
        Insert: {
          chunk_count?: number | null
          created_at?: string
          error_message?: string | null
          file_path: string
          file_size?: number | null
          id?: string
          mime_type?: string | null
          processed_segments?: number | null
          status?: string
          title: string
          total_segments?: number | null
          updated_at?: string
          uploaded_by?: string | null
        }
        Update: {
          chunk_count?: number | null
          created_at?: string
          error_message?: string | null
          file_path?: string
          file_size?: number | null
          id?: string
          mime_type?: string | null
          processed_segments?: number | null
          status?: string
          title?: string
          total_segments?: number | null
          updated_at?: string
          uploaded_by?: string | null
        }
        Relationships: []
      }
      ledger_entries: {
        Row: {
          book: string
          created_at: string
          customer_id: string
          discount_amount: number
          entry_date: string
          id: string
          imported_by: string | null
          is_free: boolean
          item_code: string | null
          item_name: string
          kind: string
          legacy_customer_code: string | null
          paid_amount: number
          quantity: number | null
          recorded_at: string | null
          source: string
          source_key: string
          spec: string | null
          staff: string | null
          supply_amount: number
          total_amount: number
          unit: string | null
          unit_price: number
          vat_amount: number
        }
        Insert: {
          book?: string
          created_at?: string
          customer_id: string
          discount_amount?: number
          entry_date: string
          id?: string
          imported_by?: string | null
          is_free?: boolean
          item_code?: string | null
          item_name?: string
          kind: string
          legacy_customer_code?: string | null
          paid_amount?: number
          quantity?: number | null
          recorded_at?: string | null
          source?: string
          source_key: string
          spec?: string | null
          staff?: string | null
          supply_amount?: number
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
          id?: string
          imported_by?: string | null
          is_free?: boolean
          item_code?: string | null
          item_name?: string
          kind?: string
          legacy_customer_code?: string | null
          paid_amount?: number
          quantity?: number | null
          recorded_at?: string | null
          source?: string
          source_key?: string
          spec?: string | null
          staff?: string | null
          supply_amount?: number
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
      machine_attachments: {
        Row: {
          brand: string | null
          catalog_id: string | null
          created_at: string | null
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
        Insert: {
          brand?: string | null
          catalog_id?: string | null
          created_at?: string | null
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
      machine_photos: {
        Row: {
          compressed_size: number | null
          created_at: string
          file_name: string
          file_path: string
          id: string
          machine_id: string
          mime_type: string
          original_size: number | null
          updated_at: string
          uploaded_by: string | null
        }
        Insert: {
          compressed_size?: number | null
          created_at?: string
          file_name: string
          file_path: string
          id?: string
          machine_id: string
          mime_type?: string
          original_size?: number | null
          updated_at?: string
          uploaded_by?: string | null
        }
        Update: {
          compressed_size?: number | null
          created_at?: string
          file_name?: string
          file_path?: string
          id?: string
          machine_id?: string
          mime_type?: string
          original_size?: number | null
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
        ]
      }
      machine_sales_history: {
        Row: {
          created_at: string
          event_date: string
          event_type: string
          from_customer_id: string | null
          id: string
          machine_id: string
          mileage: number | null
          notes: string | null
          price: number | null
          to_customer_id: string | null
          updated_at: string
          updated_by: string | null
        }
        Insert: {
          created_at?: string
          event_date: string
          event_type: string
          from_customer_id?: string | null
          id?: string
          machine_id: string
          mileage?: number | null
          notes?: string | null
          price?: number | null
          to_customer_id?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          created_at?: string
          event_date?: string
          event_type?: string
          from_customer_id?: string | null
          id?: string
          machine_id?: string
          mileage?: number | null
          notes?: string | null
          price?: number | null
          to_customer_id?: string | null
          updated_at?: string
          updated_by?: string | null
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
          classification: string | null
          created_at: string
          customer_id: string | null
          ecu_hp: number | null
          ecu_mapped: boolean | null
          engine_number: string | null
          entry_date: string
          id: string
          machine_type: string
          manufacturer: string | null
          model_name: string
          notes: string | null
          purchase_price: number | null
          sale_date: string | null
          sale_price: number | null
          salesperson: string | null
          search_vec: unknown
          serial_number: string
          status: string
          updated_at: string
          updated_by: string | null
        }
        Insert: {
          classification?: string | null
          created_at?: string
          customer_id?: string | null
          ecu_hp?: number | null
          ecu_mapped?: boolean | null
          engine_number?: string | null
          entry_date: string
          id?: string
          machine_type: string
          manufacturer?: string | null
          model_name: string
          notes?: string | null
          purchase_price?: number | null
          sale_date?: string | null
          sale_price?: number | null
          salesperson?: string | null
          search_vec?: unknown
          serial_number: string
          status?: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          classification?: string | null
          created_at?: string
          customer_id?: string | null
          ecu_hp?: number | null
          ecu_mapped?: boolean | null
          engine_number?: string | null
          entry_date?: string
          id?: string
          machine_type?: string
          manufacturer?: string | null
          model_name?: string
          notes?: string | null
          purchase_price?: number | null
          sale_date?: string | null
          sale_price?: number | null
          salesperson?: string | null
          search_vec?: unknown
          serial_number?: string
          status?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "machines_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
        ]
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
          phone: string | null
          priority: string | null
          requested: string | null
          scheduled_on: string | null
          sheet_raw: Json | null
          sheet_row: number | null
          status: string
          technician: string | null
          updated_at: string
          updated_by: string | null
        }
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
          phone?: string | null
          priority?: string | null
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
          phone?: string | null
          priority?: string | null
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
        ]
      }
      operation_repair_draft_parts: {
        Row: {
          created_at: string | null
          draft_id: string
          id: string
          part_code: string | null
          part_name: string
          quantity: number | null
          unit_price: number | null
        }
        Insert: {
          created_at?: string | null
          draft_id: string
          id?: string
          part_code?: string | null
          part_name: string
          quantity?: number | null
          unit_price?: number | null
        }
        Update: {
          created_at?: string | null
          draft_id?: string
          id?: string
          part_code?: string | null
          part_name?: string
          quantity?: number | null
          unit_price?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "operation_repair_draft_parts_draft_id_fkey"
            columns: ["draft_id"]
            isOneToOne: false
            referencedRelation: "operation_repair_drafts"
            referencedColumns: ["id"]
          },
        ]
      }
      operation_repair_drafts: {
        Row: {
          branch: string
          created_at: string | null
          customer_name: string | null
          description: string | null
          id: string
          is_finalized: boolean | null
          labor_cost: number | null
          machine_type: string | null
          model: string | null
          operating_hours: number | null
          row_index: number
          technician: string | null
          updated_at: string | null
        }
        Insert: {
          branch: string
          created_at?: string | null
          customer_name?: string | null
          description?: string | null
          id?: string
          is_finalized?: boolean | null
          labor_cost?: number | null
          machine_type?: string | null
          model?: string | null
          operating_hours?: number | null
          row_index: number
          technician?: string | null
          updated_at?: string | null
        }
        Update: {
          branch?: string
          created_at?: string | null
          customer_name?: string | null
          description?: string | null
          id?: string
          is_finalized?: boolean | null
          labor_cost?: number | null
          machine_type?: string | null
          model?: string | null
          operating_hours?: number | null
          row_index?: number
          technician?: string | null
          updated_at?: string | null
        }
        Relationships: []
      }
      operation_rows: {
        Row: {
          address: string | null
          branch: string
          contact_note: string | null
          contacted: string | null
          created_at: string
          customer_name: string | null
          dispatch_date: string | null
          entry_date: string | null
          id: string
          is_completed: boolean
          location: string | null
          machine: string | null
          model: string | null
          notes: string | null
          phone: string | null
          priority: string
          repair_done_date: string | null
          repair_start_date: string | null
          requirements: string | null
          row_index: number
          serial_number: string | null
          source_tab: string
          status_label: string | null
          technician: string | null
          updated_at: string
          updated_by: string | null
          writer: string | null
        }
        Insert: {
          address?: string | null
          branch: string
          contact_note?: string | null
          contacted?: string | null
          created_at?: string
          customer_name?: string | null
          dispatch_date?: string | null
          entry_date?: string | null
          id?: string
          is_completed?: boolean
          location?: string | null
          machine?: string | null
          model?: string | null
          notes?: string | null
          phone?: string | null
          priority?: string
          repair_done_date?: string | null
          repair_start_date?: string | null
          requirements?: string | null
          row_index: number
          serial_number?: string | null
          source_tab?: string
          status_label?: string | null
          technician?: string | null
          updated_at?: string
          updated_by?: string | null
          writer?: string | null
        }
        Update: {
          address?: string | null
          branch?: string
          contact_note?: string | null
          contacted?: string | null
          created_at?: string
          customer_name?: string | null
          dispatch_date?: string | null
          entry_date?: string | null
          id?: string
          is_completed?: boolean
          location?: string | null
          machine?: string | null
          model?: string | null
          notes?: string | null
          phone?: string | null
          priority?: string
          repair_done_date?: string | null
          repair_start_date?: string | null
          requirements?: string | null
          row_index?: number
          serial_number?: string | null
          source_tab?: string
          status_label?: string | null
          technician?: string | null
          updated_at?: string
          updated_by?: string | null
          writer?: string | null
        }
        Relationships: []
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
          paid_at: string | null
          period_end: string | null
          period_start: string | null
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
          paid_at?: string | null
          period_end?: string | null
          period_start?: string | null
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
          paid_at?: string | null
          period_end?: string | null
          period_start?: string | null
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
      part_hold_items: {
        Row: {
          hold_id: string
          id: string
          part_code: string
          part_name: string
          quantity: number
        }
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
          quantity: number
          receipt_id: string
          received_at: string | null
          received_by: string | null
          received_location: string | null
          received_qty: number | null
          status: string
          unit_price: number
        }
        Insert: {
          alt_part_code?: string | null
          amount?: number
          created_at?: string
          id?: string
          line_no?: number
          location?: string | null
          part_code: string
          part_name?: string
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
          source: string
          status: string
          supply_amount: number | null
          total_amount: number | null
          updated_at: string
          vat_amount: number | null
          vendor_id: string | null
          vendor_name: string | null
        }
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
          source?: string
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
          source?: string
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
        }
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
      push_subscriptions: {
        Row: {
          auth: string
          created_at: string
          endpoint: string
          fail_count: number
          id: string
          kind: string
          last_success_at: string | null
          p256dh: string
          topics: string[]
          user_agent: string | null
          user_id: string
        }
        Insert: {
          auth: string
          created_at?: string
          endpoint: string
          fail_count?: number
          id?: string
          kind?: string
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
      quote_products: {
        Row: {
          brand: string | null
          category: string | null
          created_at: string
          description: string | null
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
        Insert: {
          brand?: string | null
          category?: string | null
          created_at?: string
          description?: string | null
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
          memo: string | null
          quote_date: string
          quote_number: string
          signature_data: string | null
          subtotal: number
          total_amount: number
          trade_in_amount: number
          updated_at: string
          updated_by: string | null
        }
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
          memo?: string | null
          quote_date?: string
          quote_number: string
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
          memo?: string | null
          quote_date?: string
          quote_number?: string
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
        ]
      }
      repair_error_codes: {
        Row: {
          action_taken: string | null
          created_at: string
          error_code: string
          id: string
          is_resolved: boolean
          notes: string | null
          photo_paths: string[]
          repair_id: string
          resolved_at: string | null
          symptom: string | null
          updated_at: string
          updated_by: string | null
        }
        Insert: {
          action_taken?: string | null
          created_at?: string
          error_code: string
          id?: string
          is_resolved?: boolean
          notes?: string | null
          photo_paths?: string[]
          repair_id: string
          resolved_at?: string | null
          symptom?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          action_taken?: string | null
          created_at?: string
          error_code?: string
          id?: string
          is_resolved?: boolean
          notes?: string | null
          photo_paths?: string[]
          repair_id?: string
          resolved_at?: string | null
          symptom?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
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
          id: string
          is_done: boolean
          row_index: number
        }
        Insert: {
          branch: string
          content: string
          created_at?: string
          done_at?: string | null
          id?: string
          is_done?: boolean
          row_index: number
        }
        Update: {
          branch?: string
          content?: string
          created_at?: string
          done_at?: string | null
          id?: string
          is_done?: boolean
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
          created_at: string
          free_reason: string | null
          id: string
          is_free_service: boolean
          labor_cost: number | null
          machine_id: string
          notes: string | null
          operating_hours: number | null
          repair_content: string
          repair_date: string
          search_vec: unknown
          technician: string | null
          total_cost: number | null
          updated_at: string
          updated_by: string | null
          waived_amount: number
        }
        Insert: {
          accounting_posted?: boolean
          created_at?: string
          free_reason?: string | null
          id?: string
          is_free_service?: boolean
          labor_cost?: number | null
          machine_id: string
          notes?: string | null
          operating_hours?: number | null
          repair_content: string
          repair_date: string
          search_vec?: unknown
          technician?: string | null
          total_cost?: number | null
          updated_at?: string
          updated_by?: string | null
          waived_amount?: number
        }
        Update: {
          accounting_posted?: boolean
          created_at?: string
          free_reason?: string | null
          id?: string
          is_free_service?: boolean
          labor_cost?: number | null
          machine_id?: string
          notes?: string | null
          operating_hours?: number | null
          repair_content?: string
          repair_date?: string
          search_vec?: unknown
          technician?: string | null
          total_cost?: number | null
          updated_at?: string
          updated_by?: string | null
          waived_amount?: number
        }
        Relationships: [
          {
            foreignKeyName: "repairs_machine_id_fkey"
            columns: ["machine_id"]
            isOneToOne: false
            referencedRelation: "machines"
            referencedColumns: ["id"]
          },
        ]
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
      staff_live_locations: {
        Row: {
          accuracy: number | null
          employee_id: string
          lat: number | null
          lng: number | null
          name: string
          sharing: boolean
          updated_at: string
          user_id: string
        }
        Insert: {
          accuracy?: number | null
          employee_id: string
          lat?: number | null
          lng?: number | null
          name: string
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
      user_roles: {
        Row: {
          id: string
          role: Database["public"]["Enums"]["app_role"]
          updated_at: string
          updated_by: string | null
          user_id: string
        }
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
          phone: string | null
          representative: string | null
        }
        Insert: {
          business_number?: string | null
          created_at?: string
          id?: string
          items?: string | null
          name: string
          notes?: string | null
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
      yanmar_supply_prices: {
        Row: {
          created_at: string
          effective_date: string
          part_code: string
          part_name: string | null
          supply_price: number
        }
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
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      approve_bank_deposit: {
        Args: { _allocations: Json; _deposit_id: string }
        Returns: undefined
      }
      create_part_sale: { Args: { _items: Json; _sale: Json }; Returns: string }
      current_employee_branch: { Args: { _user_id: string }; Returns: string }
      delete_part_sale: { Args: { _sale_id: string }; Returns: undefined }
      get_user_role: {
        Args: { _user_id: string }
        Returns: Database["public"]["Enums"]["app_role"]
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
      is_chat_room_member: {
        Args: { _room_id: string; _user_id: string }
        Returns: boolean
      }
      is_staff: { Args: { _user_id: string }; Returns: boolean }
      kr_is_holiday: { Args: { _d: string }; Returns: boolean }
      list_chat_staff: {
        Args: never
        Returns: {
          branch: string
          display_name: string
          role: Database["public"]["Enums"]["app_role"]
          team: string
          user_id: string
        }[]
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
      merge_customers: {
        Args: { p_dst: string; p_reason?: string; p_src: string }
        Returns: Json
      }
      my_employee_name: { Args: never; Returns: string }
      next_quote_number: { Args: never; Returns: string }
      push_vapid_private: { Args: never; Returns: string }
      receive_part_receipt: {
        Args: { _items: Json; _receipt_id: string }
        Returns: Json
      }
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
      replace_insurance_estimate_items: {
        Args: { _items: Json; _repair_id: string }
        Returns: number
      }
      revert_bank_deposit: { Args: { _deposit_id: string }; Returns: undefined }
      search_diagram_parts: {
        Args: { query: string; result_limit?: number }
        Returns: {
          diagram_id: string
          match_count: number
          part_codes: string[]
        }[]
      }
      search_normalize: { Args: { value: string }; Returns: string }
      staff_directory: {
        Args: never
        Returns: {
          id: string
          is_admin: boolean
          name: string
          team: string
          user_id: string
        }[]
      }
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
