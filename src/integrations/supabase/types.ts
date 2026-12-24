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
    PostgrestVersion: "13.0.5"
  }
  public: {
    Tables: {
      admin_users: {
        Row: {
          created_at: string
          id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          user_id?: string
        }
        Relationships: []
      }
      call_sessions: {
        Row: {
          call_type: string
          caller_id: string
          created_at: string
          ended_at: string | null
          id: string
          receiver_id: string
          signal_data: Json | null
          status: string
        }
        ComputedFields: never
        Insert: {
          call_type: string
          caller_id: string
          created_at?: string
          ended_at?: string | null
          id?: string
          receiver_id: string
          signal_data?: Json | null
          status?: string
        }
        Update: {
          call_type?: string
          caller_id?: string
          created_at?: string
          ended_at?: string | null
          id?: string
          receiver_id?: string
          signal_data?: Json | null
          status?: string
        }
        Relationships: []
      }
      chat_group_members: {
        Row: {
          group_id: string
          id: string
          joined_at: string
          role: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          group_id: string
          id?: string
          joined_at?: string
          role?: string
          user_id: string
        }
        Update: {
          group_id?: string
          id?: string
          joined_at?: string
          role?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "chat_group_members_group_id_fkey"
            columns: ["group_id"]
            isOneToOne: false
            referencedRelation: "chat_groups"
            referencedColumns: ["id"]
          },
        ]
      }
      chat_groups: {
        Row: {
          avatar_url: string | null
          created_at: string
          created_by: string
          description: string | null
          id: string
          name: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          avatar_url?: string | null
          created_at?: string
          created_by: string
          description?: string | null
          id?: string
          name: string
          updated_at?: string
        }
        Update: {
          avatar_url?: string | null
          created_at?: string
          created_by?: string
          description?: string | null
          id?: string
          name?: string
          updated_at?: string
        }
        Relationships: []
      }
      community_group_members: {
        Row: {
          created_at: string
          group_id: string
          role: string
          status: string
          user_id: string
        }
        Insert: {
          created_at?: string
          group_id: string
          role?: string
          status?: string
          user_id: string
        }
        Update: {
          created_at?: string
          group_id?: string
          role?: string
          status?: string
          user_id?: string
        }
        Relationships: []
      }
      community_group_posts: {
        Row: {
          body: string
          created_at: string
          group_id: string
          id: string
          user_id: string
        }
        Insert: {
          body: string
          created_at?: string
          group_id: string
          id?: string
          user_id: string
        }
        Update: {
          body?: string
          created_at?: string
          group_id?: string
          id?: string
          user_id?: string
        }
        Relationships: []
      }
      community_groups: {
        Row: {
          created_at: string
          created_by: string
          description: string
          id: string
          name: string
          privacy: string
          updated_at: string
        }
        Insert: {
          created_at?: string
          created_by: string
          description?: string
          id?: string
          name: string
          privacy?: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          created_by?: string
          description?: string
          id?: string
          name?: string
          privacy?: string
          updated_at?: string
        }
        Relationships: []
      }
      comments: {
        Row: {
          created_at: string
          id: string
          parent_id: string | null
          post_id: string
          text: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          parent_id?: string | null
          post_id: string
          text: string
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          parent_id?: string | null
          post_id?: string
          text?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "comments_parent_id_fkey"
            columns: ["parent_id"]
            isOneToOne: false
            referencedRelation: "comments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "comments_post_id_fkey"
            columns: ["post_id"]
            isOneToOne: false
            referencedRelation: "posts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "comments_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      follows: {
        Row: {
          created_at: string
          follower_id: string
          following_id: string
          id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          follower_id: string
          following_id: string
          id?: string
        }
        Update: {
          created_at?: string
          follower_id?: string
          following_id?: string
          id?: string
        }
        Relationships: [
          {
            foreignKeyName: "follows_follower_id_fkey"
            columns: ["follower_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "follows_following_id_fkey"
            columns: ["following_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      follow_requests: {
        Row: {
          created_at: string
          requester_id: string
          target_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          requester_id: string
          target_id: string
        }
        Update: {
          created_at?: string
          requester_id?: string
          target_id?: string
        }
        Relationships: []
      }
      friend_requests: {
        Row: {
          created_at: string
          id: string
          receiver_id: string
          sender_id: string
          status: string
          updated_at: string
        }
        Insert: {
          created_at?: string
          id?: string
          receiver_id: string
          sender_id: string
          status?: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          id?: string
          receiver_id?: string
          sender_id?: string
          status?: string
          updated_at?: string
        }
        Relationships: []
      }
      friendships: {
        Row: {
          created_at: string
          user_high_id: string
          user_low_id: string
        }
        Insert: {
          created_at?: string
          user_high_id: string
          user_low_id: string
        }
        Update: {
          created_at?: string
          user_high_id?: string
          user_low_id?: string
        }
        Relationships: []
      }
      group_messages: {
        Row: {
          content: string
          created_at: string
          group_id: string
          id: string
          reply_to: string | null
          sender_id: string
        }
        ComputedFields: never
        Insert: {
          content: string
          created_at?: string
          group_id: string
          id?: string
          reply_to?: string | null
          sender_id: string
        }
        Update: {
          content?: string
          created_at?: string
          group_id?: string
          id?: string
          reply_to?: string | null
          sender_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "group_messages_group_id_fkey"
            columns: ["group_id"]
            isOneToOne: false
            referencedRelation: "chat_groups"
            referencedColumns: ["id"]
          },
        ]
      }
      likes: {
        Row: {
          created_at: string
          id: string
          post_id: string
          reaction: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          post_id: string
          reaction?: string
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          post_id?: string
          reaction?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "likes_post_id_fkey"
            columns: ["post_id"]
            isOneToOne: false
            referencedRelation: "posts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "likes_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      message_reactions: {
        Row: {
          created_at: string
          emoji: string
          message_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          emoji: string
          message_id: string
          user_id?: string
        }
        Update: {
          created_at?: string
          emoji?: string
          message_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "message_reactions_message_id_fkey"
            columns: ["message_id"]
            isOneToOne: false
            referencedRelation: "messages"
            referencedColumns: ["id"]
          },
        ]
      }
      messages: {
        Row: {
          content: string
          created_at: string
          id: string
          read_at: string | null
          receiver_id: string
          reply_to: string | null
          sender_id: string
        }
        ComputedFields: never
        Insert: {
          content: string
          created_at?: string
          id?: string
          read_at?: string | null
          receiver_id: string
          reply_to?: string | null
          sender_id: string
        }
        Update: {
          content?: string
          created_at?: string
          id?: string
          read_at?: string | null
          receiver_id?: string
          reply_to?: string | null
          sender_id?: string
        }
        Relationships: []
      }
      live_stream_messages: {
        Row: {
          content: string
          created_at: string
          id: string
          stream_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          content: string
          created_at?: string
          id?: string
          stream_id: string
          user_id: string
        }
        Update: {
          content?: string
          created_at?: string
          id?: string
          stream_id?: string
          user_id?: string
        }
        Relationships: []
      }
      live_stream_signals: {
        Row: {
          created_at: string
          id: string
          payload: Json
          recipient_id: string
          sender_id: string
          signal_type: string
          stream_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          payload?: Json
          recipient_id: string
          sender_id: string
          signal_type: string
          stream_id: string
        }
        Update: {
          created_at?: string
          id?: string
          payload?: Json
          recipient_id?: string
          sender_id?: string
          signal_type?: string
          stream_id?: string
        }
        Relationships: []
      }
      live_stream_viewers: {
        Row: {
          joined_at: string
          stream_id: string
          viewer_id: string
        }
        ComputedFields: never
        Insert: {
          joined_at?: string
          stream_id: string
          viewer_id: string
        }
        Update: {
          joined_at?: string
          stream_id?: string
          viewer_id?: string
        }
        Relationships: []
      }
      live_streams: {
        Row: {
          created_at: string
          ended_at: string | null
          heartbeat_at: string
          host_id: string
          id: string
          max_viewers: number
          status: string
          title: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          ended_at?: string | null
          heartbeat_at?: string
          host_id: string
          id?: string
          max_viewers?: number
          status?: string
          title: string
        }
        Update: {
          created_at?: string
          ended_at?: string | null
          heartbeat_at?: string
          host_id?: string
          id?: string
          max_viewers?: number
          status?: string
          title?: string
        }
        Relationships: []
      }
      notifications: {
        Row: {
          body: string | null
          created_at: string
          from_user_id: string | null
          id: string
          read: boolean
          title: string
          type: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          body?: string | null
          created_at?: string
          from_user_id?: string | null
          id?: string
          read?: boolean
          title: string
          type?: string
          user_id: string
        }
        Update: {
          body?: string | null
          created_at?: string
          from_user_id?: string | null
          id?: string
          read?: boolean
          title?: string
          type?: string
          user_id?: string
        }
        Relationships: []
      }
      playlist_songs: {
        Row: {
          album_art: string | null
          artist: string
          created_at: string
          id: string
          platform: string
          playlist_id: string
          position: number
          preview_url: string
          title: string
          track_id: string
        }
        ComputedFields: never
        Insert: {
          album_art?: string | null
          artist: string
          created_at?: string
          id?: string
          platform?: string
          playlist_id: string
          position?: number
          preview_url: string
          title: string
          track_id: string
        }
        Update: {
          album_art?: string | null
          artist?: string
          created_at?: string
          id?: string
          platform?: string
          playlist_id?: string
          position?: number
          preview_url?: string
          title?: string
          track_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "playlist_songs_playlist_id_fkey"
            columns: ["playlist_id"]
            isOneToOne: false
            referencedRelation: "playlists"
            referencedColumns: ["id"]
          },
        ]
      }
      playlists: {
        Row: {
          created_at: string
          description: string | null
          id: string
          name: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          description?: string | null
          id?: string
          name: string
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          description?: string | null
          id?: string
          name?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      posts: {
        Row: {
          audience: string
          caption: string | null
          created_at: string
          id: string
          image_url: string | null
          media_type: string
          updated_at: string
          user_id: string
          video_url: string | null
        }
        ComputedFields: never
        Insert: {
          audience?: string
          caption?: string | null
          created_at?: string
          id?: string
          image_url?: string | null
          media_type?: string
          updated_at?: string
          user_id: string
          video_url?: string | null
        }
        Update: {
          audience?: string
          caption?: string | null
          created_at?: string
          id?: string
          image_url?: string | null
          media_type?: string
          updated_at?: string
          user_id?: string
          video_url?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "posts_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      profiles: {
        Row: {
          avatar_url: string | null
          bio: string | null
          created_at: string
          full_name: string | null
          id: string
          is_private: boolean
          pixel_verified: boolean
          profile_slug: string | null
          profile_locked: boolean
          professional_mode: boolean
          show_activity: boolean
          is_deactivated: boolean
          updated_at: string
          username: string
          website: string | null
        }
        ComputedFields: never
        Insert: {
          avatar_url?: string | null
          bio?: string | null
          created_at?: string
          full_name?: string | null
          id: string
          is_private?: boolean
          pixel_verified?: boolean
          profile_slug?: string | null
          profile_locked?: boolean
          professional_mode?: boolean
          show_activity?: boolean
          is_deactivated?: boolean
          updated_at?: string
          username: string
          website?: string | null
        }
        Update: {
          avatar_url?: string | null
          bio?: string | null
          created_at?: string
          full_name?: string | null
          id?: string
          is_private?: boolean
          pixel_verified?: boolean
          profile_slug?: string | null
          profile_locked?: boolean
          professional_mode?: boolean
          show_activity?: boolean
          is_deactivated?: boolean
          updated_at?: string
          username?: string
          website?: string | null
        }
        Relationships: []
      }
      profile_details: {
        Row: {
          current_city: string
          hometown: string
          relationship_status: string
          updated_at: string
          user_id: string
          visibility: string
        }
        Insert: {
          current_city?: string
          hometown?: string
          relationship_status?: string
          updated_at?: string
          user_id: string
          visibility?: string
        }
        Update: {
          current_city?: string
          hometown?: string
          relationship_status?: string
          updated_at?: string
          user_id?: string
          visibility?: string
        }
        Relationships: []
      }
      profile_experiences: {
        Row: {
          created_at: string
          description: string
          end_date: string | null
          experience_type: string
          id: string
          organization: string
          start_date: string | null
          title: string
          user_id: string
          visibility: string
        }
        Insert: {
          created_at?: string
          description?: string
          end_date?: string | null
          experience_type: string
          id?: string
          organization: string
          start_date?: string | null
          title: string
          user_id: string
          visibility?: string
        }
        Update: {
          created_at?: string
          description?: string
          end_date?: string | null
          experience_type?: string
          id?: string
          organization?: string
          start_date?: string | null
          title?: string
          user_id?: string
          visibility?: string
        }
        Relationships: []
      }
      saved_posts: {
        Row: {
          created_at: string
          post_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          post_id: string
          user_id: string
        }
        Update: {
          created_at?: string
          post_id?: string
          user_id?: string
        }
        Relationships: []
      }
      pixel_verification_requests: {
        Row: {
          category: string
          created_at: string
          id: string
          reason: string
          review_note: string
          reviewed_at: string | null
          reviewed_by: string | null
          status: string
          user_id: string
        }
        Insert: {
          category: string
          created_at?: string
          id?: string
          reason: string
          review_note?: string
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: string
          user_id: string
        }
        Update: {
          category?: string
          created_at?: string
          id?: string
          reason?: string
          review_note?: string
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: string
          user_id?: string
        }
        Relationships: []
      }
      blocked_users: {
        Row: {
          blocked_id: string
          blocker_id: string
          created_at: string
        }
        ComputedFields: never
        Insert: {
          blocked_id: string
          blocker_id: string
          created_at?: string
        }
        Update: {
          blocked_id?: string
          blocker_id?: string
          created_at?: string
        }
        Relationships: []
      }
      content_reports: {
        Row: {
          created_at: string
          details: string
          id: string
          post_id: string | null
          reason: string
          reporter_id: string
          status: string
          target_user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          details?: string
          id?: string
          post_id?: string | null
          reason: string
          reporter_id: string
          status?: string
          target_user_id: string
        }
        Update: {
          created_at?: string
          details?: string
          id?: string
          post_id?: string | null
          reason?: string
          reporter_id?: string
          status?: string
          target_user_id?: string
        }
        Relationships: []
      }
      reel_comments: {
        Row: {
          created_at: string
          id: string
          parent_id: string | null
          reel_id: string
          text: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          parent_id?: string | null
          reel_id: string
          text: string
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          parent_id?: string | null
          reel_id?: string
          text?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "reel_comments_parent_id_fkey"
            columns: ["parent_id"]
            isOneToOne: false
            referencedRelation: "reel_comments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reel_comments_reel_id_fkey"
            columns: ["reel_id"]
            isOneToOne: false
            referencedRelation: "reels"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reel_comments_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      reel_likes: {
        Row: {
          created_at: string
          id: string
          reel_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          reel_id: string
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          reel_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "reel_likes_reel_id_fkey"
            columns: ["reel_id"]
            isOneToOne: false
            referencedRelation: "reels"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reel_likes_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      reels: {
        Row: {
          caption: string | null
          created_at: string
          duration: number | null
          id: string
          thumbnail_url: string | null
          updated_at: string
          user_id: string
          video_url: string
          views: number | null
        }
        ComputedFields: never
        Insert: {
          caption?: string | null
          created_at?: string
          duration?: number | null
          id?: string
          thumbnail_url?: string | null
          updated_at?: string
          user_id: string
          video_url: string
          views?: number | null
        }
        Update: {
          caption?: string | null
          created_at?: string
          duration?: number | null
          id?: string
          thumbnail_url?: string | null
          updated_at?: string
          user_id?: string
          video_url?: string
          views?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "reels_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      stories: {
        Row: {
          archived: boolean
          audience: string
          caption: string | null
          created_at: string
          expires_at: string
          id: string
          image_url: string
          media_type: string
          user_id: string
          video_url: string | null
        }
        ComputedFields: never
        Insert: {
          archived?: boolean
          audience?: string
          caption?: string | null
          created_at?: string
          expires_at?: string
          id?: string
          image_url: string
          media_type?: string
          user_id: string
          video_url?: string | null
        }
        Update: {
          archived?: boolean
          audience?: string
          caption?: string | null
          created_at?: string
          expires_at?: string
          id?: string
          image_url?: string
          media_type?: string
          user_id?: string
          video_url?: string | null
        }
        Relationships: []
      }
      close_friends: {
        Row: {
          created_at: string
          friend_id: string
          owner_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          friend_id: string
          owner_id: string
        }
        Update: {
          created_at?: string
          friend_id?: string
          owner_id?: string
        }
        Relationships: []
      }
      story_views: {
        Row: {
          story_id: string
          viewed_at: string
          viewer_id: string
        }
        ComputedFields: never
        Insert: {
          story_id: string
          viewed_at?: string
          viewer_id: string
        }
        Update: {
          story_id?: string
          viewed_at?: string
          viewer_id?: string
        }
        Relationships: []
      }
      story_reactions: {
        Row: {
          created_at: string
          emoji: string
          story_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          emoji: string
          story_id: string
          user_id: string
        }
        Update: {
          created_at?: string
          emoji?: string
          story_id?: string
          user_id?: string
        }
        Relationships: []
      }
      story_replies: {
        Row: {
          content: string
          created_at: string
          id: string
          sender_id: string
          story_id: string
        }
        ComputedFields: never
        Insert: {
          content: string
          created_at?: string
          id?: string
          sender_id: string
          story_id: string
        }
        Update: {
          content?: string
          created_at?: string
          id?: string
          sender_id?: string
          story_id?: string
        }
        Relationships: []
      }
      story_highlights: {
        Row: {
          created_at: string
          id: string
          owner_id: string
          title: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          owner_id: string
          title: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          id?: string
          owner_id?: string
          title?: string
          updated_at?: string
        }
        Relationships: []
      }
      story_highlight_items: {
        Row: {
          created_at: string
          highlight_id: string
          position: number
          story_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          highlight_id: string
          position?: number
          story_id: string
        }
        Update: {
          created_at?: string
          highlight_id?: string
          position?: number
          story_id?: string
        }
        Relationships: []
      }
      wallets: {
        Row: {
          balance: number
          created_at: string
          currency: string
          id: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          balance?: number
          created_at?: string
          currency?: string
          id?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          balance?: number
          created_at?: string
          currency?: string
          id?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
    are_friends: {
      Args: { _a: string; _b: string }
      Returns: boolean
    }
    can_access_message: {
      Args: { _message_id: string }
      Returns: boolean
    }
    can_view_post: {
      Args: { _post_id: string }
      Returns: boolean
    }
    can_view_reel: {
      Args: { _reel_id: string }
      Returns: boolean
    }
    block_user: {
      Args: { p_target_id: string }
      Returns: undefined
    }
    cancel_friend_request: {
      Args: { p_target_id: string }
      Returns: undefined
    }
    can_view_profile: {
      Args: { _profile_id: string }
      Returns: boolean
    }
    can_view_profile_field: {
      Args: { p_owner_id: string; p_visibility: string }
      Returns: boolean
    }
      cleanup_expired_stories: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      end_live_stream: {
        Args: { p_stream_id: string }
        Returns: undefined
      }
      heartbeat_live_stream: {
        Args: { p_stream_id: string }
        Returns: undefined
      }
      is_admin: { Args: { _user_id: string }; Returns: boolean }
      is_community_group_admin: { Args: { p_group_id: string }; Returns: boolean }
      is_community_group_member: { Args: { p_group_id: string }; Returns: boolean }
      is_community_group_owner: { Args: { p_group_id: string }; Returns: boolean }
      is_community_group_participant: { Args: { p_group_id: string }; Returns: boolean }
      get_friend_status: { Args: { p_other_user: string }; Returns: string }
      get_mutual_friend_count: { Args: { p_other_user: string }; Returns: number }
      join_live_stream: {
        Args: { p_stream_id: string }
        Returns: number
      }
      leave_live_stream: {
        Args: { p_stream_id: string }
        Returns: undefined
      }
      can_view_story: {
        Args: { p_story_id: string }
        Returns: boolean
      }
      join_community_group: { Args: { p_group_id: string }; Returns: string }
      leave_community_group: { Args: { p_group_id: string }; Returns: undefined }
      review_community_group_member: {
        Args: { p_accept: boolean; p_group_id: string; p_user_id: string }
        Returns: undefined
      }
      set_community_group_moderator: {
        Args: { p_group_id: string; p_make_moderator: boolean; p_user_id: string }
        Returns: undefined
      }
      set_professional_mode: { Args: { p_enabled: boolean }; Returns: undefined }
      save_profile_identity: {
        Args: {
          p_bio: string
          p_current_city: string
          p_details_visibility: string
          p_experience_end: string | null
          p_experience_organization: string
          p_experience_start: string | null
          p_experience_title: string
          p_experience_type: string
          p_experience_visibility: string
          p_full_name: string
          p_hometown: string
          p_profile_slug: string
          p_relationship_status: string
          p_website: string
        }
        Returns: string | null
      }
      review_pixel_verification: {
        Args: { p_request_id: string; p_review_note?: string; p_status: string }
        Returns: undefined
      }
      respond_to_friend_request: {
        Args: { p_accept: boolean; p_sender_id: string }
        Returns: undefined
      }
      remove_friend: {
        Args: { p_target_id: string }
        Returns: undefined
      }
      send_friend_request: {
        Args: { p_target_id: string }
        Returns: string
      }
      request_to_follow: {
        Args: { p_target_id: string }
        Returns: string
      }
      respond_to_follow_request: {
        Args: { p_accept: boolean; p_requester_id: string }
        Returns: undefined
      }
      transfer_funds: {
        Args: { _amount: number; _to_user: string }
        Returns: undefined
      }
      unblock_user: {
        Args: { p_target_id: string }
        Returns: undefined
      }
      users_block_each_other: {
        Args: { _first: string; _second: string }
        Returns: boolean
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
