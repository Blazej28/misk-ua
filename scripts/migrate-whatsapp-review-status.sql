-- Migration: Add review status fields to whatsapp_messages
-- Run this migration to enable message review tracking for accountants

-- Add review status columns to whatsapp_messages table
ALTER TABLE whatsapp_messages
ADD COLUMN IF NOT EXISTS is_read BOOLEAN DEFAULT false,
ADD COLUMN IF NOT EXISTS is_reviewed BOOLEAN DEFAULT false,
ADD COLUMN IF NOT EXISTS reviewed_by UUID REFERENCES users(id) ON DELETE SET NULL,
ADD COLUMN IF NOT EXISTS reviewed_at TIMESTAMPTZ,
ADD COLUMN IF NOT EXISTS attachment_reviewed BOOLEAN DEFAULT false,
ADD COLUMN IF NOT EXISTS attachment_reviewed_by UUID REFERENCES users(id) ON DELETE SET NULL,
ADD COLUMN IF NOT EXISTS attachment_reviewed_at TIMESTAMPTZ,
ADD COLUMN IF NOT EXISTS ai_response_reviewed BOOLEAN DEFAULT false,
ADD COLUMN IF NOT EXISTS ai_response_reviewed_by UUID REFERENCES users(id) ON DELETE SET NULL,
ADD COLUMN IF NOT EXISTS ai_response_reviewed_at TIMESTAMPTZ;

-- Add indexes for efficient filtering
CREATE INDEX IF NOT EXISTS idx_whatsapp_messages_is_read ON whatsapp_messages(is_read);
CREATE INDEX IF NOT EXISTS idx_whatsapp_messages_is_reviewed ON whatsapp_messages(is_reviewed);
CREATE INDEX IF NOT EXISTS idx_whatsapp_messages_attachment_reviewed ON whatsapp_messages(attachment_reviewed);
CREATE INDEX IF NOT EXISTS idx_whatsapp_messages_ai_response_reviewed ON whatsapp_messages(ai_response_reviewed);

-- Composite indexes for common query patterns
CREATE INDEX IF NOT EXISTS idx_whatsapp_messages_unread_incoming 
ON whatsapp_messages(company_id, is_read, direction) 
WHERE direction = 'incoming' AND is_read = false;

CREATE INDEX IF NOT EXISTS idx_whatsapp_messages_ai_unreviewed 
ON whatsapp_messages(company_id, ai_response_reviewed, answer_source) 
WHERE ai_response_reviewed = false;

CREATE INDEX IF NOT EXISTS idx_whatsapp_messages_attachment_unreviewed 
ON whatsapp_messages(company_id, attachment_reviewed, num_media) 
WHERE attachment_reviewed = false AND num_media > 0;

-- Comment on columns for documentation
COMMENT ON COLUMN whatsapp_messages.is_read IS 'Whether the message has been read by an accountant';
COMMENT ON COLUMN whatsapp_messages.is_reviewed IS 'Whether the message content has been reviewed/checked by an accountant';
COMMENT ON COLUMN whatsapp_messages.reviewed_by IS 'User ID of the accountant who reviewed the message';
COMMENT ON COLUMN whatsapp_messages.reviewed_at IS 'Timestamp when the message was reviewed';
COMMENT ON COLUMN whatsapp_messages.attachment_reviewed IS 'Whether message attachments have been reviewed';
COMMENT ON COLUMN whatsapp_messages.attachment_reviewed_by IS 'User ID of the accountant who reviewed the attachment';
COMMENT ON COLUMN whatsapp_messages.attachment_reviewed_at IS 'Timestamp when the attachment was reviewed';
COMMENT ON COLUMN whatsapp_messages.ai_response_reviewed IS 'Whether the AI response has been reviewed by an accountant';
COMMENT ON COLUMN whatsapp_messages.ai_response_reviewed_by IS 'User ID of the accountant who reviewed the AI response';
COMMENT ON COLUMN whatsapp_messages.ai_response_reviewed_at IS 'Timestamp when the AI response was reviewed';
