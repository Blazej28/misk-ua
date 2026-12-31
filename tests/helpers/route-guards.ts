/**
 * Wspólna lista strażników tras API dla testów route-guards i route-guard-order: nowy strażnik dopisz tutaj raz.
 */
export const ROUTE_GUARD =
  /guardCompany|requireThreadMember|getTeamAccess|requireSuperAdmin|requireCompanyAccess|requireHrAccess|requireRowCompanyAccess|requireSelf|requireStaff|requireAccountantPanel|requireUser|getSessionUser|getRealSessionUser|getRequestUser|CRON_SECRET|cronAuthorized|ADMIN_API_SECRET|isValidMetaSignature|NODE_ENV === 'production'|requireOwnProtocol|requireWriter|requireClientInvoice|requireCompanyProtocol|verifySvixSignature|commentAccessForRow|commentAccessForCompany|commGuard|isValidTwilioSignature|requireMailUser|requireMiskInbox|stampAccess|requireMailAccount|loadSource|amlContext|timesheetAccess|requireServiceAccess|canAccessCompany|requireDemoOwner|requireRefundAccess|requireOwner|guardServiceOrders|guardOrderRow|guardModule|guardAgency|statsAuthorized|requirePersonalUser|getSession\(/
