/**
 * Generated from apps/api/openapi.json by `pnpm --filter @aiplc/ts-contracts generate`.
 * Do not edit by hand: change the API, run `make openapi`, then regenerate.
 */

export interface paths {
    "/health": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Health
         * @description Report that the process is up. Dependency checks belong in a readiness probe.
         */
        get: operations["health_health_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/ready": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Ready
         * @description Report whether Postgres and Redis answer. ``503`` lists the failing checks in ``details``.
         */
        get: operations["ready_ready_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/auth/register": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Register
         * @description Create an account. The answer is the same whether or not the address has one.
         */
        post: operations["register_v1_auth_register_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/auth/email-verification": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Verify Email */
        post: operations["verify_email_v1_auth_email_verification_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/auth/email-verification/resend": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Resend Verification */
        post: operations["resend_verification_v1_auth_email_verification_resend_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/auth/sign-in": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Sign In */
        post: operations["sign_in_v1_auth_sign_in_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/auth/sign-in/mfa": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Sign In Mfa */
        post: operations["sign_in_mfa_v1_auth_sign_in_mfa_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/auth/sign-out": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Sign Out */
        post: operations["sign_out_v1_auth_sign_out_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/auth/password-reset": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Request Password Reset
         * @description Send a reset link if the address has an account. The answer is the same either way.
         */
        post: operations["request_password_reset_v1_auth_password_reset_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/auth/password-reset/confirm": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Confirm Password Reset
         * @description Set a new password; every session of the account is signed out.
         */
        post: operations["confirm_password_reset_v1_auth_password_reset_confirm_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/auth/password": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Change Password
         * @description Change the password; other sessions are signed out and this one gets a new token.
         */
        post: operations["change_password_v1_auth_password_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/auth/reauthenticate": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Reauthenticate
         * @description Confirm the password, or a TOTP or recovery code, to unlock step-up actions for 10 minutes.
         *
         *     Only a code unlocks the actions that need the second factor (``mfa_required``).
         */
        post: operations["reauthenticate_v1_auth_reauthenticate_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/auth/sessions": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** List Sessions */
        get: operations["list_sessions_v1_auth_sessions_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/auth/sessions/{session_id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        /**
         * Revoke Session
         * @description Revoke one session. Ending another session needs step-up (ASVS 5.0 V7.5.2).
         */
        delete: operations["revoke_session_v1_auth_sessions__session_id__delete"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/auth/sessions/revoke-others": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Revoke Other Sessions */
        post: operations["revoke_other_sessions_v1_auth_sessions_revoke_others_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/auth/mfa": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Mfa Status */
        get: operations["mfa_status_v1_auth_mfa_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/auth/mfa/totp/setup": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Mfa Totp Setup
         * @description Start TOTP setup (step-up). Confirm it with a code from the authenticator app.
         */
        post: operations["mfa_totp_setup_v1_auth_mfa_totp_setup_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/auth/mfa/totp/confirm": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Mfa Totp Confirm */
        post: operations["mfa_totp_confirm_v1_auth_mfa_totp_confirm_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/auth/mfa/totp": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        /** Mfa Totp Disable */
        delete: operations["mfa_totp_disable_v1_auth_mfa_totp_delete"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/auth/mfa/recovery-codes": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Mfa Regenerate Recovery Codes */
        post: operations["mfa_regenerate_recovery_codes_v1_auth_mfa_recovery_codes_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/auth/mfa-reset/confirm": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Confirm Recovery */
        post: operations["confirm_recovery_v1_auth_mfa_reset_confirm_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/auth/mfa-reset/cancel": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Cancel Recovery */
        post: operations["cancel_recovery_v1_auth_mfa_reset_cancel_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/auth/deletion/cancel": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Cancel Account Deletion */
        post: operations["cancel_account_deletion_v1_auth_deletion_cancel_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/me/export": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Export */
        get: operations["export_v1_me_export_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/me/terms": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Terms History */
        get: operations["terms_history_v1_me_terms_get"];
        put?: never;
        /** Accept Terms */
        post: operations["accept_terms_v1_me_terms_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/me": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Get Me */
        get: operations["get_me_v1_me_get"];
        put?: never;
        post?: never;
        /** Request Deletion */
        delete: operations["request_deletion_v1_me_delete"];
        options?: never;
        head?: never;
        /** Update Me */
        patch: operations["update_me_v1_me_patch"];
        trace?: never;
    };
    "/v1/admin/overview": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Overview */
        get: operations["overview_v1_admin_overview_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/admin/staff": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Staff */
        get: operations["staff_v1_admin_staff_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/admin/users": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Users */
        get: operations["users_v1_admin_users_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/admin/users/{user_id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** User */
        get: operations["user_v1_admin_users__user_id__get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/admin/users/{user_id}/suspend": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** User Suspend */
        post: operations["user_suspend_v1_admin_users__user_id__suspend_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/admin/users/{user_id}/reactivate": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** User Restore */
        post: operations["user_restore_v1_admin_users__user_id__reactivate_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/admin/users/{user_id}/sessions/revoke": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** User Logout */
        post: operations["user_logout_v1_admin_users__user_id__sessions_revoke_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/admin/users/{user_id}/verification-email": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** User Verify */
        post: operations["user_verify_v1_admin_users__user_id__verification_email_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/admin/users/{user_id}/password-reset-email": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** User Password */
        post: operations["user_password_v1_admin_users__user_id__password_reset_email_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/admin/users/{user_id}/mfa-reset": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** User Start */
        post: operations["user_start_v1_admin_users__user_id__mfa_reset_post"];
        /** User Cancel */
        delete: operations["user_cancel_v1_admin_users__user_id__mfa_reset_delete"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/admin/users/{user_id}/limits": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        /** User Limit */
        put: operations["user_limit_v1_admin_users__user_id__limits_put"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/admin/organizations": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Organizations */
        get: operations["organizations_v1_admin_organizations_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/admin/organizations/{organization_id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Organization */
        get: operations["organization_v1_admin_organizations__organization_id__get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/admin/organizations/{organization_id}/suspend": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Suspend Organization */
        post: operations["suspend_organization_v1_admin_organizations__organization_id__suspend_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/admin/organizations/{organization_id}/reactivate": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Restore Organization */
        post: operations["restore_organization_v1_admin_organizations__organization_id__reactivate_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/admin/organizations/{organization_id}/limits": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        /** Organization Limit */
        put: operations["organization_limit_v1_admin_organizations__organization_id__limits_put"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/admin/runs": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** List Runs */
        get: operations["list_runs_v1_admin_runs_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/admin/runs/{run_id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Run */
        get: operations["run_v1_admin_runs__run_id__get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/admin/runs/{run_id}/cancel": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Cancel */
        post: operations["cancel_v1_admin_runs__run_id__cancel_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/admin/usage": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Report */
        get: operations["report_v1_admin_usage_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/admin/usage/budget": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        /** Budget */
        put: operations["budget_v1_admin_usage_budget_put"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/admin/switches": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Switches */
        get: operations["switches_v1_admin_switches_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/admin/switches/{switch}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        /** Change Switch */
        put: operations["change_switch_v1_admin_switches__switch__put"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/admin/sessions/revoke-all": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Revoke All */
        post: operations["revoke_all_v1_admin_sessions_revoke_all_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/admin/registration": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Registration */
        get: operations["registration_v1_admin_registration_get"];
        /** Update Registration */
        put: operations["update_registration_v1_admin_registration_put"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/admin/beta-invitations": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Invitations */
        get: operations["invitations_v1_admin_beta_invitations_get"];
        put?: never;
        /** Invite */
        post: operations["invite_v1_admin_beta_invitations_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/admin/beta-invitations/{invitation_id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        /** Revoke Invite */
        delete: operations["revoke_invite_v1_admin_beta_invitations__invitation_id__delete"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/admin/deployments": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Fleet */
        get: operations["fleet_v1_admin_deployments_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/admin/audit": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Log */
        get: operations["log_v1_admin_audit_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/admin/users/{user_id}/deletion": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** User Delete */
        post: operations["user_delete_v1_admin_users__user_id__deletion_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/me/active-organization": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        /**
         * Set Active Organization
         * @description Switch organisation. The session gets a new token (a privilege change).
         */
        put: operations["set_active_organization_v1_me_active_organization_put"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/organizations": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Create Organization */
        post: operations["create_organization_v1_organizations_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/organizations/{organization_id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Get Organization */
        get: operations["get_organization_v1_organizations__organization_id__get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        /** Rename Organization */
        patch: operations["rename_organization_v1_organizations__organization_id__patch"];
        trace?: never;
    };
    "/v1/organizations/{organization_id}/members": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** List Members */
        get: operations["list_members_v1_organizations__organization_id__members_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/organizations/{organization_id}/members/{user_id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        /**
         * Remove Member
         * @description Remove a member, or leave when ``user_id`` is your own.
         */
        delete: operations["remove_member_v1_organizations__organization_id__members__user_id__delete"];
        options?: never;
        head?: never;
        /** Change Member Role */
        patch: operations["change_member_role_v1_organizations__organization_id__members__user_id__patch"];
        trace?: never;
    };
    "/v1/organizations/{organization_id}/invitations": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** List Invitations */
        get: operations["list_invitations_v1_organizations__organization_id__invitations_get"];
        put?: never;
        /** Create Invitation */
        post: operations["create_invitation_v1_organizations__organization_id__invitations_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/organizations/{organization_id}/invitations/{invitation_id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        /** Revoke Invitation */
        delete: operations["revoke_invitation_v1_organizations__organization_id__invitations__invitation_id__delete"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/invitations/accept": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Accept Invitation */
        post: operations["accept_invitation_v1_invitations_accept_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/projects": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** List Projects */
        get: operations["list_projects_v1_projects_get"];
        put?: never;
        /** Create Project */
        post: operations["create_project_v1_projects_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/projects/{project_id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Get Project */
        get: operations["get_project_v1_projects__project_id__get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        /** Update Project */
        patch: operations["update_project_v1_projects__project_id__patch"];
        trace?: never;
    };
    "/v1/projects/{project_id}/archive": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Archive Project */
        post: operations["archive_project_v1_projects__project_id__archive_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/projects/{project_id}/restore": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Restore Project */
        post: operations["restore_project_v1_projects__project_id__restore_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/toolchain/compile": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Compile Source
         * @description Compile one Structured Text source and return its diagnostics.
         *
         *     Returns 200 whether or not the program compiled: compile errors are the result.
         */
        post: operations["compile_source_v1_toolchain_compile_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/toolchain/info": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Toolchain Info
         * @description The pinned compiler and runtime. Read from configuration; needs no running service.
         */
        get: operations["toolchain_info_v1_toolchain_info_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/ladder/validate": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Validate Ladder
         * @description Check a ladder model and list its problems.
         *
         *     Returns 200 whether or not the model is valid: the problems are the result.
         */
        post: operations["validate_ladder_v1_ladder_validate_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/ladder/compile": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Compile Ladder Model
         * @description Compile a valid ladder model to Structured Text. The same model gives the same text.
         */
        post: operations["compile_ladder_model_v1_ladder_compile_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/plants": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * List Plants
         * @description The reference plant catalogue.
         */
        get: operations["list_plants_v1_plants_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/plants/{plant_id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Get Plant
         * @description The full definition with the fixed safety rules applied to it.
         *
         *     The ETag is the version hash: a client holding that version gets 304.
         */
        get: operations["get_plant_v1_plants__plant_id__get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/plants/{plant_id}/reference-trace": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Get Reference Trace
         * @description The golden program's committed trace for one scenario (`trace.v1`).
         */
        get: operations["get_reference_trace_v1_plants__plant_id__reference_trace_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/projects/{project_id}/programs": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** List Programs */
        get: operations["list_programs_v1_projects__project_id__programs_get"];
        put?: never;
        /** Save Program */
        post: operations["save_program_v1_projects__project_id__programs_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/programs/{program_id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Get Program */
        get: operations["get_program_v1_programs__program_id__get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/programs/{program_id}/ladder": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Get Program Ladder
         * @description The program for the ladder view. An ST program has no ladder: the view shows its source.
         */
        get: operations["get_program_ladder_v1_programs__program_id__ladder_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/projects/{project_id}/program-draft": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Get Program Draft */
        get: operations["get_program_draft_v1_projects__project_id__program_draft_get"];
        /** Put Program Draft */
        put: operations["put_program_draft_v1_projects__project_id__program_draft_put"];
        post?: never;
        /** Delete Program Draft */
        delete: operations["delete_program_draft_v1_projects__project_id__program_draft_delete"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/runs": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Create Run */
        post: operations["create_run_v1_runs_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/runs/{run_id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Get Run */
        get: operations["get_run_v1_runs__run_id__get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/projects/{project_id}/runs": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** List Runs */
        get: operations["list_runs_v1_projects__project_id__runs_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/runs/{run_id}/cancel": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Cancel Run */
        post: operations["cancel_run_v1_runs__run_id__cancel_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/runs/{run_id}/report": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Get Report */
        get: operations["get_report_v1_runs__run_id__report_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/runs/{run_id}/trace": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Get Trace */
        get: operations["get_trace_v1_runs__run_id__trace_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/runs/{run_id}/internal-values": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Get Internal Values
         * @description What the PLC held inside while the scenario ran, for the ladder view. Display only.
         *
         *     404 when nothing was recorded: ST programs, runs from before this was added, failed reads.
         */
        get: operations["get_internal_values_v1_runs__run_id__internal_values_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/programs/{program_id}/exports": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Get Program Exports
         * @description What an export will say about this program, and which formats it has.
         *
         *     Show the verification before a download. A format that is not available has its reasons.
         */
        get: operations["get_program_exports_v1_programs__program_id__exports_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/programs/{program_id}/export": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Export Program
         * @description Download the program as Structured Text or PLCopen XML (Structured Text bodies).
         *
         *     A program that failed or was not verified can be exported too; the file says so first.
         */
        get: operations["export_program_v1_programs__program_id__export_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/projects/{project_id}/spec": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Read Spec */
        get: operations["read_spec_v1_projects__project_id__spec_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        /** Edit Spec */
        patch: operations["edit_spec_v1_projects__project_id__spec_patch"];
        trace?: never;
    };
    "/v1/projects/{project_id}/spec/confirm": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Confirm Spec */
        post: operations["confirm_spec_v1_projects__project_id__spec_confirm_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/projects/{project_id}/spec/versions/{version_id}/bench": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Read Bench
         * @description A confirmed version's scripted bench or its pinned level 2 plant with fixed checks.
         */
        get: operations["read_bench_v1_projects__project_id__spec_versions__version_id__bench_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/projects/{project_id}/spec/messages": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Send Message */
        post: operations["send_message_v1_projects__project_id__spec_messages_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/runs/{run_id}/rounds": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Rounds */
        get: operations["rounds_v1_runs__run_id__rounds_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/runs/{run_id}/explanation": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Explanation */
        get: operations["explanation_v1_runs__run_id__explanation_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/runs/{run_id}/agent-log": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Agent Log */
        get: operations["agent_log_v1_runs__run_id__agent_log_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/plant-components": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Plant Components */
        get: operations["plant_components_v1_plant_components_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/projects/{project_id}/plant": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Read Plant */
        get: operations["read_plant_v1_projects__project_id__plant_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        /** Edit Plant */
        patch: operations["edit_plant_v1_projects__project_id__plant_patch"];
        trace?: never;
    };
    "/v1/projects/{project_id}/plant/propose": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Request Proposal */
        post: operations["request_proposal_v1_projects__project_id__plant_propose_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/projects/{project_id}/plant/confirm": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Confirm Plant */
        post: operations["confirm_plant_v1_projects__project_id__plant_confirm_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/benchmark/summaries": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * List Benchmark Summaries
         * @description The published summaries, newest first. Empty until a paid run has been published.
         */
        get: operations["list_benchmark_summaries_v1_benchmark_summaries_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/benchmark/summaries/{summary_id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Get Benchmark Summary
         * @description One published summary: settings, stages, comparisons, dropped repeats and every task.
         */
        get: operations["get_benchmark_summary_v1_benchmark_summaries__summary_id__get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/benchmark/comparisons": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Compare Benchmark Summaries
         * @description Compare published configurations on common scored repeats.
         */
        get: operations["compare_benchmark_summaries_v1_benchmark_comparisons_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/me/usage": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Get Usage */
        get: operations["get_usage_v1_me_usage_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/site": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Get Site
         * @description Whether this instance stands at a rig, and whether you are at its computer.
         */
        get: operations["get_site_v1_site_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/targets": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** List Targets */
        get: operations["list_targets_v1_targets_get"];
        put?: never;
        /**
         * Register Target
         * @description Register the controller of this site. A site has one target.
         */
        post: operations["register_target_v1_targets_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/targets/{target_id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Get Target */
        get: operations["get_target_v1_targets__target_id__get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/targets/{target_id}/versions": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Change Target
         * @description Save a new version of the profile. Requests for the old version can no longer be approved.
         */
        post: operations["change_target_v1_targets__target_id__versions_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/targets/{target_id}/status": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Get Target Status
         * @description What the site worker last read from the runtime.
         */
        get: operations["get_target_status_v1_targets__target_id__status_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/deployments": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** List Deployments */
        get: operations["list_deployments_v1_deployments_get"];
        put?: never;
        /**
         * Request Deployment
         * @description Ask for a passed run's program to be deployed. An owner or administrator approves it at the
         *     rig within 24 hours. `422 not_deployable` has a `reason` for each problem.
         */
        post: operations["request_deployment_v1_deployments_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/deployments/{deployment_id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Get Deployment */
        get: operations["get_deployment_v1_deployments__deployment_id__get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/deployments/{deployment_id}/approval-token": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Review Deployment
         * @description Everything the approval covers, with a token that approves exactly that for 5 minutes.
         */
        post: operations["review_deployment_v1_deployments__deployment_id__approval_token_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/deployments/{deployment_id}/approve": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Approve Deployment
         * @description Approve what the token covers. The site worker then replaces the program on the rig.
         */
        post: operations["approve_deployment_v1_deployments__deployment_id__approve_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/deployments/{deployment_id}/stop": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Stop Deployment
         * @description Withdraw a request, or stop the program on the rig. Works from anywhere, asks for nothing.
         */
        post: operations["stop_deployment_v1_deployments__deployment_id__stop_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/audit": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * List Audit Events
         * @description Who did what to this organisation's deployments or targets, newest first.
         */
        get: operations["list_audit_events_v1_audit_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
}
export type webhooks = Record<string, never>;
export interface components {
    schemas: {
        /** Accepted */
        Accepted: {
            /**
             * Status
             * @default accepted
             * @constant
             */
            status: "accepted";
        };
        /** ActionEvent */
        ActionEvent: {
            /** T Ms */
            t_ms: number;
            /**
             * Type
             * @constant
             */
            type: "action";
            /** Signal */
            signal: string;
            /** Value */
            value: boolean | number;
        };
        /** ActiveOrganization */
        ActiveOrganization: {
            /**
             * Organization Id
             * Format: uuid
             */
            organization_id: string;
        };
        /** AgentEffort */
        AgentEffort: {
            /** Rounds */
            rounds: number;
            /**
             * Calls
             * @description Answers asked for: every round and every corrected ladder.
             */
            calls: number;
            /** Input Tokens */
            input_tokens: number;
            /** Output Tokens */
            output_tokens: number;
            /**
             * Cost Usd
             * @description An unsettled charge counts in full.
             */
            cost_usd: number;
            /**
             * Seconds
             * @description Wall-clock time of the run, with simulation.
             */
            seconds: number;
            /**
             * Limit Reached
             * @description The run reached its time limit; its best completed round was scored.
             */
            limit_reached: boolean;
        };
        /** AgentRunCreate */
        AgentRunCreate: {
            /**
             * Mode
             * @constant
             */
            mode: "agent";
            /**
             * Spec Version Id
             * Format: uuid
             */
            spec_version_id: string;
            /** Plant Id */
            plant_id?: string | null;
            /**
             * Seed
             * @default 0
             */
            seed: number;
        };
        /** AirPumpParams */
        AirPumpParams: {
            /** Tank */
            tank: string;
            /**
             * Feedback Delay S
             * @default 0.2
             */
            feedback_delay_s: number;
        };
        /** AirPumpSpec */
        AirPumpSpec: {
            /** Id */
            id: string;
            /** Name */
            name?: string | null;
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            type: "air_pump";
            params: components["schemas"]["AirPumpParams"];
            bind: components["schemas"]["DriveBind"];
        };
        /** AppliedSafetyRule */
        AppliedSafetyRule: {
            /**
             * Id
             * @example SR-ESTOP
             */
            id: string;
            /** Text */
            text: string;
            /**
             * Fixed
             * @description Applied in code to every run; no API can remove or edit it.
             * @default true
             * @constant
             */
            fixed: true;
            /** Expressions */
            expressions: components["schemas"]["SafetyRuleExpression"][];
        };
        /**
         * ApprovalReview
         * @description Everything the approval covers.
         */
        ApprovalReview: {
            deployment: components["schemas"]["DeploymentOut"];
            /** Profile */
            profile: {
                [key: string]: unknown;
            };
            /** @description The program that will be stopped. */
            replaces: components["schemas"]["DeploymentOut"] | null;
            /** Same Person */
            same_person: boolean;
            /** Token */
            token: string;
            /**
             * Expires At
             * Format: date-time
             */
            expires_at: string;
        };
        /** ApproveIn */
        ApproveIn: {
            /** Token */
            token: string;
            /** Program Name */
            program_name: string;
            /** Program Version */
            program_version: number;
            /**
             * At Rig
             * @constant
             */
            at_rig: true;
        };
        /** AssertionResult */
        AssertionResult: {
            /** Id */
            id: string;
            /**
             * Fixed
             * @description True for the fixed safety rules (`SR-…`).
             */
            fixed: boolean;
            /** Text */
            text: string;
            /** Expression */
            expression: string;
            /**
             * Status
             * @enum {string}
             */
            status: "passed" | "failed";
            /** Checks */
            checks: number;
            /** Failures */
            failures: components["schemas"]["TraceFailure"][];
        };
        /** AssertionSpec */
        AssertionSpec: {
            /** Id */
            id: string;
            /** Text */
            text: string;
            /** Expression */
            expression: string;
            /** Scenarios */
            scenarios?: string[] | null;
        };
        /** Attempt */
        Attempt: {
            /** Round */
            round: number;
            /**
             * Program Id
             * Format: uuid
             */
            program_id: string;
            compile: components["schemas"]["ReportCompile"] | null;
            /** Failures */
            failures: components["schemas"]["FailedCheck"][];
            /** Selected */
            selected: boolean;
        };
        /** AuditEntry */
        AuditEntry: {
            /**
             * Id
             * Format: uuid
             */
            id: string;
            /**
             * Occurred At
             * Format: date-time
             */
            occurred_at: string;
            /** Type */
            type: string;
            /** @description Null for what the system did. */
            actor: components["schemas"]["Person"] | null;
            /** Details */
            details: {
                [key: string]: unknown;
            };
        };
        /** AuditItem */
        AuditItem: {
            /**
             * Id
             * Format: uuid
             */
            id: string;
            /** Event Type */
            event_type: string;
            /**
             * Occurred At
             * Format: date-time
             */
            occurred_at: string;
            /** Actor User Id */
            actor_user_id: string | null;
            /** Subject User Id */
            subject_user_id: string | null;
            /** Organization Id */
            organization_id: string | null;
            /** Reason */
            reason: string | null;
            /** Os User */
            os_user: string | null;
            /** Search */
            search: string | null;
            /** Target */
            target: string | null;
        };
        /** AuditPage */
        AuditPage: {
            /** Items */
            items: components["schemas"]["AuditEntry"][];
            /** Next Cursor */
            next_cursor: string | null;
        };
        /**
         * AuditedEntity
         * @enum {string}
         */
        AuditedEntity: "deployment" | "target";
        /** BaselineEffort */
        BaselineEffort: {
            /** Input Tokens */
            input_tokens: number;
            /** Output Tokens */
            output_tokens: number;
            /** Cost Usd */
            cost_usd: number;
        };
        /** BetaItem */
        BetaItem: {
            /**
             * Id
             * Format: uuid
             */
            id: string;
            /** Email */
            email: string;
            /**
             * Created At
             * Format: date-time
             */
            created_at: string;
            /**
             * Expires At
             * Format: date-time
             */
            expires_at: string;
            /** Used At */
            used_at: string | null;
            /** Revoked At */
            revoked_at: string | null;
        };
        "Block-Input": components["schemas"]["Timer"] | components["schemas"]["UpCounter-Input"] | components["schemas"]["DownCounter-Input"];
        "Block-Output": components["schemas"]["Timer"] | components["schemas"]["UpCounter-Output"] | components["schemas"]["DownCounter-Output"];
        /** BudgetChange */
        BudgetChange: {
            /** Reason */
            reason: string;
            /** Monthly Usd */
            monthly_usd: number;
        };
        /** BudgetInfo */
        BudgetInfo: {
            /** Paused */
            paused: boolean;
            /** Monthly Usd */
            monthly_usd: number;
            /** Today Usd */
            today_usd: number;
            /** Month Usd */
            month_usd: number;
        };
        /** ChangePlant */
        ChangePlant: {
            /** Revision */
            revision: number;
            /** Components */
            components: {
                [key: string]: unknown;
            }[];
        };
        /**
         * Changed
         * @description Task repeats (``task#repeat``) that pass in only one of two stages.
         */
        Changed: {
            /** Gained */
            gained: string[];
            /** Lost */
            lost: string[];
        };
        /** CodeRequest */
        CodeRequest: {
            /** Code */
            code: string;
        };
        /**
         * Coil
         * @description A normal (``coil``), ``set`` or ``reset`` coil.
         */
        Coil: {
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            type: "coil" | "reset" | "set";
            /** Tag */
            tag: string;
        };
        /** CommandBind */
        CommandBind: {
            /** Command */
            command: string;
        };
        /** Compare */
        Compare: {
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            type: "compare";
            /**
             * Op
             * @enum {string}
             */
            op: "=" | "<>" | "<" | "<=" | ">" | ">=";
            /** Left */
            left: string;
            /**
             * Right
             * @description An INT name or number, or for a timer's ET milliseconds or a named time.
             */
            right: string | number;
        };
        /** Comparison */
        Comparison: {
            /**
             * Before
             * @enum {string}
             */
            before: "first_answer" | "validated" | "repaired" | "structured_text";
            /**
             * After
             * @enum {string}
             */
            after: "first_answer" | "validated" | "repaired" | "structured_text";
            held_out: components["schemas"]["Changed"];
            visible: components["schemas"]["Changed"];
        };
        /** CompileRequest */
        CompileRequest: {
            /**
             * Source
             * @description The whole Structured Text program as one file, at most 64 KiB in UTF-8.
             * @example PROGRAM main
             *       VAR a : INT; END_VAR
             *       a := a + 1;
             *     END_PROGRAM
             */
            source: string;
        };
        /** CompileResult */
        CompileResult: {
            /**
             * Ok
             * @description True when the program compiled; it may still carry warnings.
             */
            ok: boolean;
            /**
             * Diagnostics
             * @description Errors and warnings in the compiler's order, messages unchanged.
             */
            diagnostics: components["schemas"]["Diagnostic"][];
            compiler: components["schemas"]["CompilerName"];
            /**
             * Duration Ms
             * @description Wall-clock time, sandbox start included.
             */
            duration_ms: number;
        };
        /** CompilerName */
        CompilerName: {
            /**
             * Name
             * @example strucpp
             */
            name: string;
            /**
             * Version
             * @example 1.0.0
             */
            version: string;
        };
        /**
         * ConfigurationComparison
         * @description Matched outcomes only. Deltas are right minus left in percentage points.
         */
        ConfigurationComparison: {
            left: components["schemas"]["Estimates"];
            right: components["schemas"]["Estimates"];
            difference: components["schemas"]["Estimates"];
        };
        /** Confirm */
        Confirm: {
            /** Reason */
            reason: string;
            /** Confirmation */
            confirmation: string;
        };
        /**
         * ConfirmedIoPoint
         * @description A point of ``io-spec.v1`` or ``plants.v1``. Fields that a ladder does not use are ignored.
         */
        ConfirmedIoPoint: {
            /** Tag */
            tag: string;
            /**
             * Type
             * @enum {string}
             */
            type: "BOOL" | "INT";
            /**
             * Direction
             * @enum {string}
             */
            direction: "input" | "output";
            /** Address */
            address: number;
            /** Class */
            class?: ("actuator" | "indicator") | null;
        };
        /**
         * Contact
         * @description Normally open (``no``) or normally closed (``nc``).
         */
        Contact: {
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            type: "nc" | "no";
            /** Tag */
            tag: string;
        };
        /** ConveyorParams */
        ConveyorParams: {
            /**
             * Period S
             * @default 2
             */
            period_s: number;
        };
        /** ConveyorSpec */
        ConveyorSpec: {
            /** Id */
            id: string;
            /** Name */
            name?: string | null;
            bind: components["schemas"]["SensorDriveBind"];
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            type: "conveyor";
            /**
             * @default {
             *       "period_s": 2
             *     }
             */
            params: components["schemas"]["ConveyorParams"];
        };
        /** CounterSpec */
        CounterSpec: {
            /** Id */
            id: string;
            /** Name */
            name?: string | null;
            bind: components["schemas"]["SensorDriveBind"];
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            type: "counter_sensor";
            /** @default {} */
            params: components["schemas"]["_Model"];
        };
        /** Customer */
        Customer: {
            /**
             * Id
             * Format: uuid
             */
            id: string;
            /** Email */
            email: string;
            /** Display Name */
            display_name: string;
            /**
             * Created At
             * Format: date-time
             */
            created_at: string;
            /** Email Verified At */
            email_verified_at: string | null;
            /** Suspended At */
            suspended_at: string | null;
            /** Suspension Reason */
            suspension_reason: string | null;
        };
        /** DeploymentCreate */
        DeploymentCreate: {
            /**
             * Run Id
             * Format: uuid
             */
            run_id: string;
            /**
             * Target Id
             * Format: uuid
             */
            target_id: string;
        };
        /** DeploymentDetail */
        DeploymentDetail: {
            /**
             * Id
             * Format: uuid
             */
            id: string;
            /**
             * Project Id
             * Format: uuid
             */
            project_id: string;
            /**
             * Target Id
             * Format: uuid
             */
            target_id: string;
            /** Target Name */
            target_name: string;
            /** Target Version */
            target_version: number;
            /** Board Type */
            board_type: string;
            /**
             * Program Id
             * Format: uuid
             */
            program_id: string;
            /** Program Name */
            program_name: string;
            /** Program Version */
            program_version: number;
            /** Program Sha256 */
            program_sha256: string;
            /**
             * Run Id
             * Format: uuid
             */
            run_id: string;
            status: components["schemas"]["DeploymentStatus"];
            failure: components["schemas"]["DeploymentFailure"] | null;
            stop_reason: components["schemas"]["StopReason"] | null;
            /** Stop State */
            stop_state: ("requested" | "unconfirmed") | null;
            /**
             * Cleared
             * @description False while the runtime may still hold the program.
             */
            cleared: boolean;
            /** Replaces */
            replaces: string | null;
            requested_by: components["schemas"]["Person"];
            /**
             * Requested At
             * Format: date-time
             */
            requested_at: string;
            /**
             * Expires At
             * Format: date-time
             */
            expires_at: string;
            approved_by: components["schemas"]["Person"] | null;
            /** Approved At */
            approved_at: string | null;
            /**
             * Same Person
             * @description Whether requester and approver were one person. Null before the approval.
             */
            same_person: boolean | null;
            stopped_by: components["schemas"]["Person"] | null;
            /** Stop Requested At */
            stop_requested_at: string | null;
            /** Started At */
            started_at: string | null;
            /** Ended At */
            ended_at: string | null;
            /**
             * History
             * @description Oldest first.
             */
            history: components["schemas"]["AuditEntry"][];
        };
        /**
         * DeploymentFailure
         * @enum {string}
         */
        DeploymentFailure: "approval_outdated" | "runtime_unreachable" | "stop_failed" | "compile_failed" | "program_changed" | "toolchain_changed" | "build_failed" | "start_failed" | "worker_lost" | "internal";
        /** DeploymentItem */
        DeploymentItem: {
            /**
             * Id
             * Format: uuid
             */
            id: string;
            /**
             * Target Id
             * Format: uuid
             */
            target_id: string;
            /**
             * Organization Id
             * Format: uuid
             */
            organization_id: string;
            /**
             * Requested At
             * Format: date-time
             */
            requested_at: string;
            /** Status */
            status: string;
        };
        /** DeploymentOut */
        DeploymentOut: {
            /**
             * Id
             * Format: uuid
             */
            id: string;
            /**
             * Project Id
             * Format: uuid
             */
            project_id: string;
            /**
             * Target Id
             * Format: uuid
             */
            target_id: string;
            /** Target Name */
            target_name: string;
            /** Target Version */
            target_version: number;
            /** Board Type */
            board_type: string;
            /**
             * Program Id
             * Format: uuid
             */
            program_id: string;
            /** Program Name */
            program_name: string;
            /** Program Version */
            program_version: number;
            /** Program Sha256 */
            program_sha256: string;
            /**
             * Run Id
             * Format: uuid
             */
            run_id: string;
            status: components["schemas"]["DeploymentStatus"];
            failure: components["schemas"]["DeploymentFailure"] | null;
            stop_reason: components["schemas"]["StopReason"] | null;
            /** Stop State */
            stop_state: ("requested" | "unconfirmed") | null;
            /**
             * Cleared
             * @description False while the runtime may still hold the program.
             */
            cleared: boolean;
            /** Replaces */
            replaces: string | null;
            requested_by: components["schemas"]["Person"];
            /**
             * Requested At
             * Format: date-time
             */
            requested_at: string;
            /**
             * Expires At
             * Format: date-time
             */
            expires_at: string;
            approved_by: components["schemas"]["Person"] | null;
            /** Approved At */
            approved_at: string | null;
            /**
             * Same Person
             * @description Whether requester and approver were one person. Null before the approval.
             */
            same_person: boolean | null;
            stopped_by: components["schemas"]["Person"] | null;
            /** Stop Requested At */
            stop_requested_at: string | null;
            /** Started At */
            started_at: string | null;
            /** Ended At */
            ended_at: string | null;
        };
        /** DeploymentPage */
        DeploymentPage: {
            /** Items */
            items: components["schemas"]["DeploymentOut"][];
            /** Next Cursor */
            next_cursor: string | null;
        };
        /**
         * DeploymentStatus
         * @enum {string}
         */
        DeploymentStatus: "requested" | "approved" | "deploying" | "running" | "failed" | "stopped" | "expired";
        /**
         * Diagnostic
         * @description One compiler message, located in the submitted source when the compiler says where.
         */
        Diagnostic: {
            /**
             * Line
             * @description 1-based line, null if unlocated
             */
            line?: number | null;
            /**
             * Column
             * @description 1-based column
             */
            column?: number | null;
            /**
             * End Line
             * @description End line of the span
             */
            end_line?: number | null;
            /**
             * End Column
             * @description End column (exclusive)
             */
            end_column?: number | null;
            /**
             * Severity
             * @enum {string}
             */
            severity: "error" | "warning" | "info";
            /**
             * Code
             * @description The compiler's diagnostic code
             */
            code?: string | null;
            /**
             * Message
             * @description The compiler's own message, unchanged
             */
            message: string;
        };
        /** Diagram */
        Diagram: {
            /** Width */
            width: number;
            /** Height */
            height: number;
            /** Items */
            items: (components["schemas"]["DiagramItem"] | components["schemas"]["PassiveItem"])[];
            /**
             * Links
             * @default []
             */
            links: components["schemas"]["DiagramLink"][];
        };
        /** DiagramItem */
        DiagramItem: {
            /** Ref */
            ref: string;
            /**
             * Symbol
             * @enum {string}
             */
            symbol: "tank" | "pump" | "valve" | "motor" | "level_switch" | "level_sensor" | "settling_tank" | "air_pump" | "turbidity_sensor" | "pushbutton" | "selector" | "estop" | "lamp";
            /** X */
            x: number;
            /** Y */
            y: number;
            /** Label */
            label?: string | null;
        };
        /** DiagramLink */
        DiagramLink: {
            /** From */
            from: string;
            /** To */
            to: string;
            /**
             * Kind
             * @enum {string}
             */
            kind: "pipe" | "signal";
        };
        /** Distribution */
        Distribution: {
            /** Minimum */
            minimum: number;
            /** Q1 */
            q1: number;
            /** Median */
            median: number;
            /** Q3 */
            q3: number;
            /** Maximum */
            maximum: number;
        };
        /** DownCounter */
        "DownCounter-Input": {
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            type: "ctd";
            /** Name */
            name: string;
            /** Preset */
            preset: number;
            load: components["schemas"]["Logic-Input"];
        };
        /** DownCounter */
        "DownCounter-Output": {
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            type: "ctd";
            /** Name */
            name: string;
            /** Preset */
            preset: number;
            load: components["schemas"]["Logic-Output"];
        };
        /** DriveBind */
        DriveBind: {
            /** Command */
            command: string;
            /** Feedback */
            feedback?: string | null;
        };
        /** Dropped */
        Dropped: {
            /** Task */
            task: string;
            /** Repeat */
            repeat: number;
            /**
             * Reason
             * @description The fault that stayed after the retries; not the model's.
             */
            reason: string;
        };
        /** Edit */
        Edit: {
            /** Revision */
            revision: number;
            /**
             * Plant Id
             * @description Omitted keeps the chosen plant, null means no plant (level 1).
             */
            plant_id?: string | null;
            draft: components["schemas"]["IOSpec"];
        };
        /**
         * Effort
         * @description Totals over the scored repeats, and the average rounds and time of an agent run.
         */
        Effort: {
            /** Mean Rounds */
            mean_rounds: number | null;
            /** Mean Seconds */
            mean_seconds: number | null;
            /** Agent Calls */
            agent_calls: number;
            /** Agent Tokens */
            agent_tokens: number;
            /** Agent Cost Usd */
            agent_cost_usd: number;
            /** Baseline Tokens */
            baseline_tokens: number;
            /** Baseline Cost Usd */
            baseline_cost_usd: number;
            /**
             * Total Cost Usd
             * @description Every charge of the benchmark, dropped ones too.
             */
            total_cost_usd: number;
        };
        /** Environment */
        Environment: {
            /** Simulator Version */
            simulator_version: string;
            /** Sandbox Image */
            sandbox_image: string;
            /** Runtime Image */
            runtime_image: string;
            /** Runtime Version */
            runtime_version: string;
            /** Compiler */
            compiler: string;
        };
        /** ErrorBody */
        ErrorBody: {
            code: components["schemas"]["ErrorCode"];
            /** Message */
            message: string;
            /** Retryable */
            retryable: boolean;
            /** Request Id */
            request_id: string;
            /** Details */
            details?: {
                [key: string]: unknown;
            }[] | null;
        };
        /**
         * ErrorCode
         * @enum {string}
         */
        ErrorCode: "bad_request" | "invalid_token" | "unauthorized" | "invalid_credentials" | "policy_acceptance_required" | "forbidden" | "email_not_verified" | "reauthentication_required" | "mfa_required" | "mfa_setup_required" | "account_suspended" | "organization_suspended" | "ai_paused" | "runs_paused" | "registration_closed" | "totp_required" | "off_site" | "not_found" | "method_not_allowed" | "conflict" | "approval_changed" | "payload_too_large" | "validation_error" | "not_deployable" | "rate_limited" | "internal_error" | "service_unavailable" | "timeout";
        /**
         * ErrorResponse
         * @description The body of every error response.
         */
        ErrorResponse: {
            error: components["schemas"]["ErrorBody"];
        };
        /**
         * Estimate
         * @description Rates and paired differences in percentage points, with a 95% interval.
         */
        Estimate: {
            /** Value */
            value: number;
            /** Low */
            low: number | null;
            /** High */
            high: number | null;
        };
        /** Estimates */
        Estimates: {
            /** Task Count */
            task_count: number;
            /** Scored */
            scored: number;
            /** Seed */
            seed: number;
            /** Draws */
            draws: number;
            /** Held Out */
            held_out: {
                [key: string]: components["schemas"]["Estimate"];
            };
            /** Visible */
            visible: {
                [key: string]: components["schemas"]["Estimate"];
            };
        };
        /** EstopFault */
        EstopFault: {
            /** Id */
            id: string;
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            type: "estop";
            /** Description */
            description: string;
            /** At S */
            at_s: number;
            /** Duration S */
            duration_s: number;
        };
        /** Event */
        Event: {
            /**
             * Type
             * @enum {string}
             */
            type: "delta" | "done" | "error";
            /** Text */
            text?: string | null;
            /** Revision */
            revision?: number | null;
            /** Code */
            code?: string | null;
        };
        /**
         * ExportFormat
         * @enum {string}
         */
        ExportFormat: "st" | "plcopen-xml";
        /** ExportFormatOut */
        ExportFormatOut: {
            format: components["schemas"]["ExportFormat"];
            /** Filename */
            filename: string;
            /** Available */
            available: boolean;
            /**
             * Reasons
             * @description Empty when the format is available.
             */
            reasons: components["schemas"]["ExportReason"][];
        };
        /**
         * ExportReason
         * @description Why a program has no export in a format.
         */
        ExportReason: {
            code: components["schemas"]["RefusalCode"];
            /** Message */
            message: string;
            /**
             * Line
             * @description The line of the program's source, when there is one.
             */
            line: number | null;
        };
        /**
         * ExportVerification
         * @description What the exported file says was verified (``export.md`` section 2).
         */
        ExportVerification: {
            /**
             * Status
             * @enum {string}
             */
            status: "passed" | "failed" | "not_verified";
            /** Summary */
            summary: string;
            /** Run Id */
            run_id?: string | null;
            /** Verification Level */
            verification_level?: string | null;
            /** Plant Name */
            plant_name?: string | null;
            /** Scenarios Passed */
            scenarios_passed?: number | null;
            /** Scenarios Total */
            scenarios_total?: number | null;
            /** Assertions Failed */
            assertions_failed?: number | null;
            /** Finished At */
            finished_at?: string | null;
        };
        /** FailedCheck */
        FailedCheck: {
            /** Scenario */
            scenario: string;
            /** Id */
            id: string;
            /** Text */
            text?: string | null;
            /** Failures */
            failures: components["schemas"]["ReportFailure"][];
        };
        /**
         * FailureCategory
         * @enum {string}
         */
        FailureCategory: "compile_error" | "assertions_failed" | "cancelled" | "time_limit" | "sandbox_error" | "runtime_error" | "plant_not_polled" | "trace_invalid" | "worker_lost" | "worker_shutdown" | "internal" | "provider_error" | "ai_paused" | "budget_exhausted" | "no_usable_program";
        /** FaultEvent */
        FaultEvent: {
            /** T Ms */
            t_ms: number;
            /**
             * Type
             * @enum {string}
             */
            type: "fault_on" | "fault_off";
            /** Fault */
            fault: string;
        };
        /** Fleet */
        Fleet: {
            targets: components["schemas"]["Page_TargetItem_"];
            deployments: components["schemas"]["Page_DeploymentItem_"];
        };
        /** HealthResponse */
        HealthResponse: {
            /**
             * Status
             * @constant
             */
            status: "ok";
            /** Version */
            version: string;
        };
        /** HeaterParams */
        HeaterParams: {
            /**
             * Rate Per S
             * @default 1
             */
            rate_per_s: number;
        };
        /** HeaterSpec */
        HeaterSpec: {
            /** Id */
            id: string;
            /** Name */
            name?: string | null;
            bind: components["schemas"]["SensorDriveBind"];
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            type: "heater";
            /**
             * @default {
             *       "rate_per_s": 1
             *     }
             */
            params: components["schemas"]["HeaterParams"];
        };
        /** io-spec.v1 */
        IOSpec: {
            /** @constant */
            version: 1;
            io: ({
                tag: string;
                /** @enum {unknown} */
                type: "BOOL" | "INT";
                /** @enum {unknown} */
                direction: "input" | "output";
                address: number;
                description: string;
                /** @enum {unknown} */
                role?: "estop";
                /** @enum {unknown} */
                active?: "high" | "low";
                /** @enum {unknown} */
                class?: "actuator" | "indicator";
                unit?: string;
                scale?: {
                    raw_min: number;
                    raw_max: number;
                    eng_min: number;
                    eng_max: number;
                };
            } & (unknown & unknown & unknown & unknown & unknown))[];
            interlocks: {
                outputs: string[];
                reason: string;
            }[];
            /** @description Scripted scenarios. The 16-scenario bench reserves one additional slot for each E-stop input, with at least one slot reserved. */
            scenarios: {
                id: string;
                description: string;
                duration_s: number;
                faults?: string[];
                actions?: ({
                    at_s: number;
                    press: string;
                    hold_s?: number;
                } | {
                    at_s: number;
                    set: string;
                    value: boolean | number;
                })[];
            }[];
            assertions: {
                id: string;
                text: string;
                expression: string;
                scenarios?: string[];
            }[];
            timers: string[];
            steps: string[];
            assumptions: string[];
            open_questions: string[];
        };
        /** Interlock */
        Interlock: {
            /** Outputs */
            outputs: [
                string,
                string
            ];
            /** Reason */
            reason: string;
        };
        /**
         * InternalValue
         * @description One value of the ladder at every read.
         */
        InternalValue: {
            /**
             * Name
             * @description As the ladder reads it: a tag, a variable, `T1.Q`, `C1.CV`.
             */
            name: string;
            /**
             * Type
             * @description TIME values are milliseconds.
             * @enum {string}
             */
            type: "BOOL" | "INT" | "TIME";
            /**
             * Values
             * @description One value per entry of `t_ms`.
             */
            values: (boolean | number)[];
        };
        /**
         * InternalValues
         * @description `internal-values.v1`: what the PLC held inside while a scenario ran. For display only.
         */
        InternalValues: {
            /**
             * Version
             * @constant
             */
            version: 1;
            /** Scenario */
            scenario: string;
            /**
             * T Ms
             * @description When each read was made, on the scenario's clock.
             */
            t_ms: number[];
            /** Values */
            values: components["schemas"]["InternalValue"][];
        };
        /** InvitationAccept */
        InvitationAccept: {
            /** Token */
            token: string;
        };
        /** InvitationCreate */
        InvitationCreate: {
            /**
             * Email
             * Format: email
             */
            email: string;
            /** @default member */
            role: components["schemas"]["Role"];
        };
        /** InvitationOut */
        InvitationOut: {
            /**
             * Id
             * Format: uuid
             */
            id: string;
            /** Email */
            email: string;
            role: components["schemas"]["Role"];
            /** Invited By User Id */
            invited_by_user_id: string | null;
            /**
             * Created At
             * Format: date-time
             */
            created_at: string;
            /**
             * Expires At
             * Format: date-time
             */
            expires_at: string;
        };
        /** InvitationPage */
        InvitationPage: {
            /** Items */
            items: components["schemas"]["InvitationOut"][];
            /** Next Cursor */
            next_cursor: string | null;
        };
        /** Invite */
        Invite: {
            /** Reason */
            reason: string;
            /**
             * Email
             * Format: email
             */
            email: string;
        };
        /** IoPoint */
        IoPoint: {
            /** Tag */
            tag: string;
            /**
             * Type
             * @enum {string}
             */
            type: "BOOL" | "INT";
            /**
             * Direction
             * @enum {string}
             */
            direction: "input" | "output";
            /** Address */
            address: number;
            /** Description */
            description: string;
            /** Role */
            role?: "estop" | null;
            /** Active */
            active?: ("high" | "low") | null;
            /** Class */
            class?: ("actuator" | "indicator") | null;
            /** Unit */
            unit?: string | null;
            scale?: components["schemas"]["Scale"] | null;
            /** @description The Modbus table, derived from type and direction (output only). */
            readonly table: components["schemas"]["Table"];
            /**
             * Iec Location
             * @description The derived IEC located-variable address (output only).
             */
            readonly iec_location: string;
        };
        /** JammedActuatorFault */
        JammedActuatorFault: {
            /** Id */
            id: string;
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            type: "jammed_actuator";
            /** Description */
            description: string;
            /**
             * At S
             * @default 0
             */
            at_s: number;
            /** Target */
            target: string;
        };
        /** KnownBad */
        KnownBad: {
            /** File */
            file: string;
            /** Description */
            description: string;
            /** Scenario */
            scenario: string;
            /** Fails */
            fails: string;
        };
        /** LadderCompilation */
        LadderCompilation: {
            /**
             * Source
             * @description Structured Text, as it would be saved and run.
             */
            source: string;
            /** Sha256 */
            sha256: string;
            /** Size Bytes */
            size_bytes: number;
            /** Source Map */
            source_map: components["schemas"]["RungLinesOut"][];
        };
        /** LadderCompileRequest */
        LadderCompileRequest: {
            ladder: components["schemas"]["LadderModel-Input"];
        };
        /** LadderIoPoint */
        LadderIoPoint: {
            /** Tag */
            tag: string;
            /**
             * Type
             * @enum {string}
             */
            type: "BOOL" | "INT";
            /**
             * Direction
             * @enum {string}
             */
            direction: "input" | "output";
            /** Address */
            address: number;
            /**
             * Class
             * @description Outputs only. Omitted or null on an output means actuator.
             */
            class?: ("actuator" | "indicator") | null;
            /** Description */
            description?: string | null;
        };
        /** LadderModel */
        "LadderModel-Input": {
            /**
             * Version
             * @constant
             */
            version: 1;
            /** Name */
            name: string;
            /** Io */
            io: components["schemas"]["LadderIoPoint"][];
            /** Variables */
            variables: components["schemas"]["LadderVariable"][];
            /**
             * Times
             * @description Named process times (B9).
             * @default []
             */
            times: components["schemas"]["LadderTime"][];
            /** Rungs */
            rungs: components["schemas"]["Rung-Input"][];
        };
        /** LadderModel */
        "LadderModel-Output": {
            /**
             * Version
             * @constant
             */
            version: 1;
            /** Name */
            name: string;
            /** Io */
            io: components["schemas"]["LadderIoPoint"][];
            /** Variables */
            variables: components["schemas"]["LadderVariable"][];
            /**
             * Times
             * @description Named process times (B9).
             * @default []
             */
            times: components["schemas"]["LadderTime"][];
            /** Rungs */
            rungs: components["schemas"]["Rung-Output"][];
        };
        /** LadderProblem */
        LadderProblem: {
            /**
             * Code
             * @description A stable code of ladder.v1 section 3.
             */
            code: string;
            /** Message */
            message: string;
            /**
             * Rung
             * @description The rung's id, or null when it is not about one rung.
             */
            rung: string | null;
            /**
             * Path
             * @example rungs[2].logic.items[0].tag
             */
            path: string;
        };
        /** LadderProgramCreate */
        LadderProgramCreate: {
            /**
             * Source Kind
             * @constant
             */
            source_kind: "ladder";
            /** @description The server compiles it; its ST is never sent. */
            ladder: components["schemas"]["LadderModel-Input"];
            /** Label */
            label?: string | null;
        };
        /**
         * LadderTime
         * @description A named process time: one constant that timers and comparisons with an ``ET`` can use.
         */
        LadderTime: {
            /** Name */
            name: string;
            /** Value Ms */
            value_ms: number;
            /** Description */
            description?: string | null;
        };
        /** LadderValidateRequest */
        LadderValidateRequest: {
            ladder: components["schemas"]["LadderModel-Input"];
            /**
             * Io
             * @description The confirmed I/O map, to check that the ladder uses exactly these points.
             */
            io?: components["schemas"]["ConfirmedIoPoint"][] | null;
        };
        /** LadderValidation */
        LadderValidation: {
            /** Valid */
            valid: boolean;
            /** Problems */
            problems: components["schemas"]["LadderProblem"][];
        };
        /** LadderVariable */
        LadderVariable: {
            /** Name */
            name: string;
            /**
             * Type
             * @enum {string}
             */
            type: "BOOL" | "INT";
            /** Initial */
            initial?: boolean | number | null;
            /** Description */
            description?: string | null;
        };
        /** LevelSensorParams */
        LevelSensorParams: {
            /** Tank */
            tank: string;
            /**
             * Noise Pct
             * @default 0
             */
            noise_pct: number;
        };
        /** LevelSensorSpec */
        LevelSensorSpec: {
            /** Id */
            id: string;
            /** Name */
            name?: string | null;
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            type: "level_sensor";
            params: components["schemas"]["LevelSensorParams"];
            bind: components["schemas"]["OutputBind"];
        };
        /** LevelSwitchParams */
        LevelSwitchParams: {
            /** Tank */
            tank: string;
            /** At Pct */
            at_pct: number;
            /**
             * True When
             * @enum {string}
             */
            true_when: "above" | "below";
            /**
             * Hysteresis Pct
             * @default 0
             */
            hysteresis_pct: number;
        };
        /** LevelSwitchSpec */
        LevelSwitchSpec: {
            /** Id */
            id: string;
            /** Name */
            name?: string | null;
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            type: "level_switch";
            params: components["schemas"]["LevelSwitchParams"];
            bind: components["schemas"]["OutputBind"];
        };
        /** LimitChange */
        LimitChange: {
            /** Reason */
            reason: string;
            key: components["schemas"]["UsageKey"];
            /** Value */
            value: number | null;
        };
        "Logic-Input": components["schemas"]["Contact"] | components["schemas"]["Compare"] | components["schemas"]["Series-Input"] | components["schemas"]["Parallel-Input"];
        "Logic-Output": components["schemas"]["Contact"] | components["schemas"]["Compare"] | components["schemas"]["Series-Output"] | components["schemas"]["Parallel-Output"];
        /** LogicRung */
        "LogicRung-Input": {
            /** Id */
            id: string;
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            kind: "logic";
            /** Comment */
            comment: string;
            /** @description Null only when every output of the rung is a move. */
            logic?: components["schemas"]["Logic-Input"] | null;
            block?: components["schemas"]["Block-Input"] | null;
            /**
             * Outputs
             * @default []
             */
            outputs: components["schemas"]["Output"][];
        };
        /** LogicRung */
        "LogicRung-Output": {
            /** Id */
            id: string;
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            kind: "logic";
            /** Comment */
            comment: string;
            /** @description Null only when every output of the rung is a move. */
            logic?: components["schemas"]["Logic-Output"] | null;
            block?: components["schemas"]["Block-Output"] | null;
            /**
             * Outputs
             * @default []
             */
            outputs: components["schemas"]["Output"][];
        };
        /** Me */
        Me: {
            policy: components["schemas"]["PolicyStatus"];
            platform_role: components["schemas"]["PlatformRole"] | null;
            /** Admin Read Expires At */
            admin_read_expires_at: string | null;
            /** Admin Write Expires At */
            admin_write_expires_at: string | null;
            user: components["schemas"]["UserInfo"];
            /** Active Organization Id */
            active_organization_id: string | null;
            /** Memberships */
            memberships: components["schemas"]["MembershipInfo"][];
            /** Recent Auth Expires At */
            recent_auth_expires_at: string | null;
            /** Recent Mfa Expires At */
            recent_mfa_expires_at: string | null;
        };
        /** MeUpdate */
        MeUpdate: {
            /** Display Name */
            display_name: string;
        };
        /** Member */
        Member: {
            /**
             * User Id
             * Format: uuid
             */
            user_id: string;
            /**
             * Organization Id
             * Format: uuid
             */
            organization_id: string;
            /** Name */
            name: string;
            /** Role */
            role: string;
            /** Email */
            email: string;
        };
        /** MemberOut */
        MemberOut: {
            /**
             * User Id
             * Format: uuid
             */
            user_id: string;
            /** Email */
            email: string;
            /** Display Name */
            display_name: string;
            role: components["schemas"]["Role"];
            /**
             * Joined At
             * Format: date-time
             */
            joined_at: string;
        };
        /** MemberPage */
        MemberPage: {
            /** Items */
            items: components["schemas"]["MemberOut"][];
            /** Next Cursor */
            next_cursor: string | null;
        };
        /** MembershipInfo */
        MembershipInfo: {
            organization: components["schemas"]["OrganizationRef"];
            role: components["schemas"]["Role"];
        };
        /** MfaSignInRequest */
        MfaSignInRequest: {
            /**
             * Code
             * @description A 6-digit TOTP code or a recovery code.
             */
            code: string;
        };
        /** MfaStatus */
        MfaStatus: {
            /** Totp Enabled */
            totp_enabled: boolean;
            /** Recovery Codes Remaining */
            recovery_codes_remaining: number;
        };
        /** ModeChange */
        ModeChange: {
            /** Reason */
            reason: string;
            /**
             * Mode
             * @enum {string}
             */
            mode: "open" | "invitation" | "closed";
        };
        /** ModelInfo */
        ModelInfo: {
            /** Provider */
            provider: string;
            /** Model */
            model: string;
            /** Input Usd Per Million */
            input_usd_per_million: string;
            /** Output Usd Per Million */
            output_usd_per_million: string;
            /** Max Output Tokens */
            max_output_tokens: number;
            /** Timeout Seconds */
            timeout_seconds: number;
            /** Round Cap */
            round_cap: number;
            /** Ladder Retries */
            ladder_retries: number;
            /** Prompt Version */
            prompt_version: number;
            /** Prompt Sha256 */
            prompt_sha256: string;
            /** St Prompt Version */
            st_prompt_version: number;
            /** St Prompt Sha256 */
            st_prompt_sha256: string;
        };
        /** MotorParams */
        MotorParams: {
            /**
             * Feedback Delay S
             * @default 0.2
             */
            feedback_delay_s: number;
        };
        /** MotorSpec */
        MotorSpec: {
            /** Id */
            id: string;
            /** Name */
            name?: string | null;
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            type: "motor";
            /**
             * @default {
             *       "feedback_delay_s": 0.2
             *     }
             */
            params: components["schemas"]["MotorParams"];
            bind: components["schemas"]["DriveBind"];
        };
        /** Move */
        Move: {
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            type: "move";
            /** Value */
            value: string | number;
            /** Tag */
            tag: string;
        };
        /** OrgDetail */
        OrgDetail: {
            /**
             * Id
             * Format: uuid
             */
            id: string;
            /** Name */
            name: string;
            /** Personal */
            personal: boolean;
            /**
             * Created At
             * Format: date-time
             */
            created_at: string;
            /** Suspended At */
            suspended_at: string | null;
            /** Suspension Reason */
            suspension_reason: string | null;
            /** Members */
            members: components["schemas"]["Member"][];
            /** Projects */
            projects: number;
            /** Runs */
            runs: {
                [key: string]: number;
            };
            /** Deployments */
            deployments: {
                [key: string]: number;
            };
            /** Overrides */
            overrides: {
                [key: string]: number;
            };
            /** Month Usd */
            month_usd: number;
        };
        /** OrgItem */
        OrgItem: {
            /**
             * Id
             * Format: uuid
             */
            id: string;
            /** Name */
            name: string;
            /** Personal */
            personal: boolean;
            /**
             * Created At
             * Format: date-time
             */
            created_at: string;
            /** Suspended At */
            suspended_at: string | null;
            /** Suspension Reason */
            suspension_reason: string | null;
        };
        /** OrganizationCreate */
        OrganizationCreate: {
            /** Name */
            name: string;
        };
        /** OrganizationOut */
        OrganizationOut: {
            /**
             * Id
             * Format: uuid
             */
            id: string;
            /** Name */
            name: string;
            /** Personal */
            personal: boolean;
            /** @description The caller's role. */
            role: components["schemas"]["Role"];
            /**
             * Created At
             * Format: date-time
             */
            created_at: string;
        };
        /** OrganizationRef */
        OrganizationRef: {
            /**
             * Id
             * Format: uuid
             */
            id: string;
            /** Name */
            name: string;
            /** Personal */
            personal: boolean;
        };
        /** OrganizationUpdate */
        OrganizationUpdate: {
            /** Name */
            name: string;
        };
        Output: components["schemas"]["Coil"] | components["schemas"]["Move"];
        /** OutputBind */
        OutputBind: {
            /** Output */
            output: string;
        };
        /** Overview */
        Overview: {
            users: components["schemas"]["UserCounts"];
            /** Organizations */
            organizations: number;
            /** Projects */
            projects: number;
            /** Runs Today */
            runs_today: {
                [key: string]: number;
            };
            /** Runs Month */
            runs_month: {
                [key: string]: number;
            };
            /** Queue Depth */
            queue_depth: number;
            /** Oldest Queued At */
            oldest_queued_at: string | null;
            /** Worker Available */
            worker_available: boolean;
            /** Sandbox Available */
            sandbox_available: boolean;
            budget: components["schemas"]["BudgetInfo"];
            /** Runs Paused */
            runs_paused: boolean;
            /** Deployments */
            deployments: {
                [key: string]: number;
            };
        };
        /** Page */
        Page_AuditItem_: {
            /** Items */
            items: components["schemas"]["AuditItem"][];
            /** Next Cursor */
            next_cursor: string | null;
        };
        /** Page */
        Page_BetaItem_: {
            /** Items */
            items: components["schemas"]["BetaItem"][];
            /** Next Cursor */
            next_cursor: string | null;
        };
        /** Page */
        Page_Customer_: {
            /** Items */
            items: components["schemas"]["Customer"][];
            /** Next Cursor */
            next_cursor: string | null;
        };
        /** Page */
        Page_DeploymentItem_: {
            /** Items */
            items: components["schemas"]["DeploymentItem"][];
            /** Next Cursor */
            next_cursor: string | null;
        };
        /** Page */
        Page_OrgItem_: {
            /** Items */
            items: components["schemas"]["OrgItem"][];
            /** Next Cursor */
            next_cursor: string | null;
        };
        /** Page */
        Page_RunInfo_: {
            /** Items */
            items: components["schemas"]["RunInfo"][];
            /** Next Cursor */
            next_cursor: string | null;
        };
        /** Page */
        Page_TargetItem_: {
            /** Items */
            items: components["schemas"]["TargetItem"][];
            /** Next Cursor */
            next_cursor: string | null;
        };
        /** Parallel */
        "Parallel-Input": {
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            type: "parallel";
            /** Items */
            items: components["schemas"]["Logic-Input"][];
        };
        /** Parallel */
        "Parallel-Output": {
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            type: "parallel";
            /** Items */
            items: components["schemas"]["Logic-Output"][];
        };
        /**
         * Part
         * @description A stage's program on the visible scenarios, or on the held-out one.
         */
        Part: {
            /** Passed */
            passed: boolean;
            /**
             * Reason
             * @description Why it failed; null when it passed.
             */
            reason: ("refused_format" | "compile_error" | "safety_rule" | "failed_check") | null;
            /** Failed Checks */
            failed_checks: string[];
            /** Fault Scenarios */
            fault_scenarios: number;
            /** Fault Scenarios Passed */
            fault_scenarios_passed: number;
        };
        /**
         * PassiveItem
         * @description Equipment drawn for orientation only: no tag, component or state, and not simulated.
         */
        PassiveItem: {
            /**
             * Passive
             * @constant
             */
            passive: true;
            /** Id */
            id: string;
            /**
             * Symbol
             * @constant
             */
            symbol: "filter_column";
            /** X */
            x: number;
            /** Y */
            y: number;
            /** Label */
            label: string;
        };
        /** PasswordChange */
        PasswordChange: {
            /** Current Password */
            current_password: string;
            /** New Password */
            new_password: string;
        };
        /** PasswordResetConfirm */
        PasswordResetConfirm: {
            /** Token */
            token: string;
            /** New Password */
            new_password: string;
        };
        /** PasswordResetRequest */
        PasswordResetRequest: {
            /**
             * Email
             * Format: email
             */
            email: string;
        };
        /**
         * Person
         * @description Both values are null after the account was deleted.
         */
        Person: {
            /** User Id */
            user_id: string | null;
            /** Display Name */
            display_name: string | null;
        };
        /** PlantDetail */
        PlantDetail: {
            /**
             * Version
             * @description The definition's content hash; also sent as the ETag.
             */
            version: string;
            /** @description The `plants.v1` definition, as validated. */
            definition: components["schemas"]["PlantSpec"];
            /** Safety Rules */
            safety_rules: components["schemas"]["AppliedSafetyRule"][];
        };
        /** PlantList */
        PlantList: {
            /** Items */
            items: components["schemas"]["PlantSummary"][];
            /**
             * Next Cursor
             * @description Always null: the catalogue fits in one page.
             */
            next_cursor?: string | null;
        };
        /**
         * PlantSpec
         * @description A plant definition as written (after schema validation).
         */
        PlantSpec: {
            /**
             * Version
             * @enum {integer}
             */
            version: 1 | 2;
            /** Id */
            id: string;
            /** Name */
            name: string;
            /** Description */
            description: string;
            /** Rig Time Of */
            rig_time_of?: string | null;
            /**
             * @default {
             *       "step_ms": 50,
             *       "scan_ms": 20,
             *       "poll_ms": 20,
             *       "startup_s": 2
             *     }
             */
            timing: components["schemas"]["Timing"];
            /** Io */
            io: components["schemas"]["IoPoint"][];
            /** Components */
            components: (components["schemas"]["ConveyorSpec"] | components["schemas"]["HeaterSpec"] | components["schemas"]["CounterSpec"] | components["schemas"]["MotorSpec"] | components["schemas"]["PumpSpec"] | components["schemas"]["ValveSpec"] | components["schemas"]["AirPumpSpec"] | components["schemas"]["TankSpec"] | components["schemas"]["SettlingTankSpec"] | components["schemas"]["LevelSwitchSpec"] | components["schemas"]["LevelSensorSpec"] | components["schemas"]["TurbiditySensorSpec"])[];
            /**
             * Interlocks
             * @default []
             */
            interlocks: components["schemas"]["Interlock"][];
            /**
             * Faults
             * @default []
             */
            faults: (components["schemas"]["StuckSensorFault"] | components["schemas"]["SensorFailureFault"] | components["schemas"]["JammedActuatorFault"] | components["schemas"]["EstopFault"])[];
            /** Scenarios */
            scenarios: components["schemas"]["Scenario"][];
            /** Assertions */
            assertions: components["schemas"]["AssertionSpec"][];
            diagram?: components["schemas"]["Diagram"] | null;
            reference?: components["schemas"]["Reference"] | null;
        };
        /** PlantState */
        PlantState: {
            /** Revision */
            revision: number;
            /**
             * Status
             * @enum {string}
             */
            status: "empty" | "proposing" | "failed" | "draft" | "confirmed";
            /** Spec Version Id */
            spec_version_id?: string | null;
            detail?: components["schemas"]["PlantDetail"] | null;
            /** Components */
            components?: {
                [key: string]: unknown;
            }[] | null;
        };
        /** PlantSummary */
        PlantSummary: {
            /**
             * Id
             * @example tank-fill-drain
             */
            id: string;
            /** Name */
            name: string;
            /** Description */
            description: string;
            /**
             * Version
             * @description The definition's content hash, `sha256:` + 64 hex digits.
             */
            version: string;
            /**
             * Rig Time Of
             * @description The plant this one repeats with real process times; null for any other.
             */
            rig_time_of: string | null;
            /**
             * Io Count
             * @description Entries in the I/O map.
             */
            io_count: number;
            /** Scenarios */
            scenarios: components["schemas"]["ScenarioSummary"][];
        };
        /**
         * PlatformRole
         * @enum {string}
         */
        PlatformRole: "support" | "administrator";
        /** PolicyStatus */
        PolicyStatus: {
            /** Terms Version */
            terms_version: string;
            /** Privacy Version */
            privacy_version: string;
            /** Accepted At */
            accepted_at: string | null;
        };
        /** PolicyVersions */
        PolicyVersions: {
            /** Terms Version */
            terms_version: string;
            /** Privacy Version */
            privacy_version: string;
        };
        /** PressAction */
        PressAction: {
            /** At S */
            at_s: number;
            /** Press */
            press: string;
            /**
             * Hold S
             * @default 0.5
             */
            hold_s: number;
        };
        /** ProgramCreate */
        ProgramCreate: {
            /**
             * Source Kind
             * @default st
             * @constant
             */
            source_kind: "st";
            /**
             * Source
             * @description Structured Text, at most 64 KiB of UTF-8.
             */
            source: string;
            /** Label */
            label?: string | null;
        };
        /** ProgramDraftEnvelope */
        ProgramDraftEnvelope: {
            draft: components["schemas"]["ProgramDraftOut"] | null;
        };
        /** ProgramDraftOut */
        ProgramDraftOut: {
            /**
             * Project Id
             * Format: uuid
             */
            project_id: string;
            /** Source */
            source: string;
            /** Sha256 */
            sha256: string;
            /** Size Bytes */
            size_bytes: number;
            /** Base Program Id */
            base_program_id: string | null;
            /** Revision */
            revision: number;
            /**
             * Updated At
             * Format: date-time
             */
            updated_at: string;
        };
        /** ProgramDraftPut */
        ProgramDraftPut: {
            /**
             * Source
             * @description Structured Text, at most 64 KiB of UTF-8; may be empty.
             */
            source: string;
            /**
             * Base Program Id
             * @description The version of this project the draft started from.
             */
            base_program_id?: string | null;
            /**
             * Revision
             * @description The draft revision the client last saw; 0 when it has none.
             */
            revision: number;
        };
        /** ProgramExports */
        ProgramExports: {
            /**
             * Program Id
             * Format: uuid
             */
            program_id: string;
            /** Version */
            version: number;
            /**
             * Written As
             * @description Both kinds are exported as Structured Text; the ladder itself is not.
             * @enum {string}
             */
            written_as: "st" | "ladder";
            /**
             * Scripted
             * @description Whether the scripted model wrote the program. Null: not recorded.
             */
            scripted: boolean | null;
            /** Draft Label */
            draft_label: string;
            verification: components["schemas"]["ExportVerification"];
            /** Formats */
            formats: components["schemas"]["ExportFormatOut"][];
        };
        /**
         * ProgramLadder
         * @description A program for the ladder view (ladder.v1 section 5).
         */
        ProgramLadder: {
            /**
             * Program Id
             * Format: uuid
             */
            program_id: string;
            source_kind: components["schemas"]["SourceKind"];
            /** @description Null for an ST program. */
            ladder: components["schemas"]["LadderModel-Output"] | null;
            /** Source */
            source: string;
            /**
             * Source Map
             * @description The ST lines of each rung. Null for an ST program.
             */
            source_map: components["schemas"]["RungLinesOut"][] | null;
        };
        /**
         * ProgramOrigin
         * @enum {string}
         */
        ProgramOrigin: "manual" | "agent";
        /** ProgramPage */
        ProgramPage: {
            /** Items */
            items: components["schemas"]["ProgramVersionSummary"][];
            /** Next Cursor */
            next_cursor: string | null;
        };
        /** ProgramVersionOut */
        ProgramVersionOut: {
            /**
             * Id
             * Format: uuid
             */
            id: string;
            /**
             * Project Id
             * Format: uuid
             */
            project_id: string;
            /**
             * Organization Id
             * Format: uuid
             */
            organization_id: string;
            /** Version */
            version: number;
            /** Label */
            label: string | null;
            /** @description Who wrote it. */
            origin: components["schemas"]["ProgramOrigin"];
            /**
             * Scripted
             * @description True: the scripted model stood in for a real one. Null: made by an agent before this was recorded (docs/specs/runs.md section 10b).
             */
            scripted: boolean | null;
            /** @description What it was written in. */
            source_kind: components["schemas"]["SourceKind"];
            /** Sha256 */
            sha256: string;
            /** Size Bytes */
            size_bytes: number;
            /** Created By User Id */
            created_by_user_id: string | null;
            /**
             * Created At
             * Format: date-time
             */
            created_at: string;
            /** Source */
            source: string;
        };
        /** ProgramVersionSummary */
        ProgramVersionSummary: {
            /**
             * Id
             * Format: uuid
             */
            id: string;
            /**
             * Project Id
             * Format: uuid
             */
            project_id: string;
            /**
             * Organization Id
             * Format: uuid
             */
            organization_id: string;
            /** Version */
            version: number;
            /** Label */
            label: string | null;
            /** @description Who wrote it. */
            origin: components["schemas"]["ProgramOrigin"];
            /**
             * Scripted
             * @description True: the scripted model stood in for a real one. Null: made by an agent before this was recorded (docs/specs/runs.md section 10b).
             */
            scripted: boolean | null;
            /** @description What it was written in. */
            source_kind: components["schemas"]["SourceKind"];
            /** Sha256 */
            sha256: string;
            /** Size Bytes */
            size_bytes: number;
            /** Created By User Id */
            created_by_user_id: string | null;
            /**
             * Created At
             * Format: date-time
             */
            created_at: string;
        };
        /** ProjectCreate */
        ProjectCreate: {
            /** Name */
            name: string;
            /** Description */
            description?: string | null;
        };
        /** ProjectOut */
        ProjectOut: {
            /**
             * Id
             * Format: uuid
             */
            id: string;
            /**
             * Organization Id
             * Format: uuid
             */
            organization_id: string;
            /** Name */
            name: string;
            /** Description */
            description: string | null;
            /** Created By User Id */
            created_by_user_id: string | null;
            /**
             * Created At
             * Format: date-time
             */
            created_at: string;
            /**
             * Updated At
             * Format: date-time
             */
            updated_at: string;
            /** Archived At */
            archived_at: string | null;
        };
        /** ProjectPage */
        ProjectPage: {
            /** Items */
            items: components["schemas"]["ProjectOut"][];
            /** Next Cursor */
            next_cursor: string | null;
        };
        /**
         * ProjectStatus
         * @enum {string}
         */
        ProjectStatus: "active" | "archived";
        /** ProjectUpdate */
        ProjectUpdate: {
            /** Name */
            name?: string | null;
            /** Description */
            description?: string | null;
        };
        /** Propose */
        Propose: {
            /** Revision */
            revision: number;
            /**
             * Spec Version Id
             * Format: uuid
             */
            spec_version_id: string;
        };
        /** Provenance */
        Provenance: {
            /** Plant Version */
            plant_version: string;
            /** Program Sha256 */
            program_sha256: string;
            compiler: components["schemas"]["ToolIdentity"];
            runtime: components["schemas"]["RuntimeIdentity"];
            /** Simulator Version */
            simulator_version: string;
            /** Seed */
            seed: number;
            timing: components["schemas"]["TraceTiming"];
        };
        /** PumpParams */
        PumpParams: {
            /** Flow Lps */
            flow_lps: number;
            /** Tank */
            tank: string;
            /** Into */
            into?: string | null;
            /**
             * Feedback Delay S
             * @default 0.2
             */
            feedback_delay_s: number;
        };
        /** PumpSpec */
        PumpSpec: {
            /** Id */
            id: string;
            /** Name */
            name?: string | null;
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            type: "pump";
            params: components["schemas"]["PumpParams"];
            bind: components["schemas"]["DriveBind"];
        };
        /**
         * Rate
         * @description A percentage never stands alone: ``passed`` of ``total`` task repeats.
         */
        Rate: {
            /** Passed */
            passed: number;
            /** Total */
            total: number;
            /**
             * Rate
             * @description 0 to 1; null when nothing was counted.
             */
            rate: number | null;
        };
        /** ReadyResponse */
        ReadyResponse: {
            /**
             * Status
             * @constant
             */
            status: "ready";
            /** Checks */
            checks: {
                [key: string]: "ok";
            };
        };
        /** Reason */
        Reason: {
            /** Reason */
            reason: string;
        };
        /** ReauthenticateRequest */
        ReauthenticateRequest: {
            /** Password */
            password?: string | null;
            /** Code */
            code?: string | null;
        };
        /** RecoveryCodes */
        RecoveryCodes: {
            /**
             * Recovery Codes
             * @description Shown once. Each works once.
             */
            recovery_codes: string[];
        };
        /** RecoveryProof */
        RecoveryProof: {
            /** Token */
            token: string;
            /** Password */
            password: string;
        };
        /** Reference */
        Reference: {
            /** Golden */
            golden: string;
            /**
             * Known Bad
             * @default []
             */
            known_bad: components["schemas"]["KnownBad"][];
        };
        /**
         * RefusalCode
         * @enum {string}
         */
        RefusalCode: "direct_address" | "shared_address" | "memory_address" | "global_variables" | "unsupported_declaration" | "unsupported_initial_value" | "nested_comment" | "unsupported_comment" | "pragma" | "characters" | "unreadable";
        /** RegisterRequest */
        RegisterRequest: {
            /** Beta Token */
            beta_token?: string | null;
            /**
             * Email
             * Format: email
             */
            email: string;
            /** Password */
            password: string;
            /** Display Name */
            display_name: string;
        };
        /** Registration */
        Registration: {
            /** Mode */
            mode: string;
        };
        /** RepeatResult */
        RepeatResult: {
            /** Repeat */
            repeat: number;
            stages: components["schemas"]["StageOutcomes"];
            agent: components["schemas"]["AgentEffort"];
            baseline: components["schemas"]["BaselineEffort"];
        };
        /** ReportAssertion */
        ReportAssertion: {
            /** Id */
            id: string;
            /** Fixed */
            fixed: boolean;
            /** Text */
            text: string;
            /** Expression */
            expression: string;
            /**
             * Status
             * @enum {string}
             */
            status: "passed" | "failed";
            /** Checks */
            checks: number;
            /** Failures */
            failures: components["schemas"]["ReportFailure"][];
        };
        /** ReportCompile */
        ReportCompile: {
            /** Ok */
            ok: boolean;
            /**
             * Diagnostics
             * @description As in `toolchain.v1`.
             */
            diagnostics: {
                [key: string]: unknown;
            }[];
        };
        /** ReportError */
        ReportError: {
            /** Message */
            message: string;
        };
        /** ReportFailure */
        ReportFailure: {
            /** Start Ms */
            start_ms: number;
            /** End Ms */
            end_ms: number;
            /** Message */
            message: string;
        };
        /** ReportPlant */
        ReportPlant: {
            /** Id */
            id: string;
            /** Name */
            name: string;
            /** Version */
            version: string;
        };
        /** ReportProgram */
        ReportProgram: {
            /**
             * Id
             * Format: uuid
             */
            id: string;
            /** Version */
            version: number;
            /** Sha256 */
            sha256: string;
            /**
             * Scripted
             * @description True: the scripted model stood in for a real one. Null: made by an agent before this was recorded (docs/specs/runs.md section 10b).
             */
            scripted: boolean | null;
        };
        /** ReportScenario */
        ReportScenario: {
            /** Id */
            id: string;
            /** Description */
            description: string;
            initial: components["schemas"]["ScenarioStart"];
            /** Faults */
            faults: string[];
            /** Duration Ms */
            duration_ms: number;
            /**
             * Outcome
             * @enum {string}
             */
            outcome: "passed" | "failed" | "not_run";
            /** Trace Sha256 */
            trace_sha256: string | null;
            /** Assertions */
            assertions: components["schemas"]["ReportAssertion"][];
        };
        /** ReportSummary */
        ReportSummary: {
            /** Scenarios Total */
            scenarios_total: number;
            /** Scenarios Passed */
            scenarios_passed: number;
            /** Scenarios Not Run */
            scenarios_not_run: number;
            /** Assertions Checked */
            assertions_checked: number;
            /** Assertions Failed */
            assertions_failed: number;
        };
        /** Revision */
        Revision: {
            /** Revision */
            revision: number;
        };
        /**
         * Role
         * @enum {string}
         */
        Role: "owner" | "admin" | "member";
        /** RoleUpdate */
        RoleUpdate: {
            role: components["schemas"]["Role"];
        };
        /** RunCreate */
        RunCreate: {
            /**
             * Program Id
             * Format: uuid
             */
            program_id: string;
            /** Plant Id */
            plant_id: string;
            /**
             * Mode
             * @default manual
             * @constant
             */
            mode: "manual";
            /**
             * Seed
             * @default 0
             */
            seed: number;
        };
        /** RunDetail */
        RunDetail: {
            /**
             * Id
             * Format: uuid
             */
            id: string;
            /**
             * Organization Id
             * Format: uuid
             */
            organization_id: string;
            /**
             * Project Id
             * Format: uuid
             */
            project_id: string;
            mode: components["schemas"]["RunMode"];
            lane: components["schemas"]["RunLane"];
            status: components["schemas"]["RunStatus"];
            failure_category: components["schemas"]["FailureCategory"] | null;
            /** Worker Id */
            worker_id: string | null;
            /**
             * Enqueued At
             * Format: date-time
             */
            enqueued_at: string;
            /** Started At */
            started_at: string | null;
            /** Finished At */
            finished_at: string | null;
            /** Cancel Requested At */
            cancel_requested_at: string | null;
            /** Plant Version */
            plant_version: string;
            verification_level: components["schemas"]["VerificationLevel"];
            /** Failing Assertions */
            failing_assertions: string[];
            /** Worker Version */
            worker_version: string | null;
            /** Simulator Version */
            simulator_version: string | null;
            /** Rounds */
            rounds: number;
            /** Cost Usd */
            cost_usd: number;
        };
        /** RunInfo */
        RunInfo: {
            /**
             * Id
             * Format: uuid
             */
            id: string;
            /**
             * Organization Id
             * Format: uuid
             */
            organization_id: string;
            /**
             * Project Id
             * Format: uuid
             */
            project_id: string;
            mode: components["schemas"]["RunMode"];
            lane: components["schemas"]["RunLane"];
            status: components["schemas"]["RunStatus"];
            failure_category: components["schemas"]["FailureCategory"] | null;
            /** Worker Id */
            worker_id: string | null;
            /**
             * Enqueued At
             * Format: date-time
             */
            enqueued_at: string;
            /** Started At */
            started_at: string | null;
            /** Finished At */
            finished_at: string | null;
            /** Cancel Requested At */
            cancel_requested_at: string | null;
            /** Plant Version */
            plant_version: string;
            verification_level: components["schemas"]["VerificationLevel"];
        };
        /**
         * RunLane
         * @description Which workers take the run (docs/specs/runs.md section 12).
         * @enum {string}
         */
        RunLane: "standard" | "long";
        /**
         * RunMode
         * @enum {string}
         */
        RunMode: "manual" | "agent";
        /** RunOut */
        RunOut: {
            /**
             * Id
             * Format: uuid
             */
            id: string;
            /**
             * Organization Id
             * Format: uuid
             */
            organization_id: string;
            /**
             * Project Id
             * Format: uuid
             */
            project_id: string;
            /** Spec Version Id */
            spec_version_id?: string | null;
            /**
             * Verification Level
             * @default reference_plant
             */
            verification_level: string;
            /** Program Id */
            program_id: string | null;
            /** Program Sha256 */
            program_sha256: string | null;
            /** Plant Id */
            plant_id: string;
            /** Plant Version */
            plant_version: string;
            mode: components["schemas"]["RunMode"];
            /** @description `long`: a plant with real process times (section 12). */
            lane: components["schemas"]["RunLane"];
            /**
             * Scripted
             * @description True: the scripted model stood in for a real one. Null: made by an agent before this was recorded (docs/specs/runs.md section 10b).
             */
            scripted: boolean | null;
            status: components["schemas"]["RunStatus"];
            failure_category: components["schemas"]["FailureCategory"] | null;
            /** Seed */
            seed: number;
            /** Time Limit Seconds */
            time_limit_seconds: number;
            /** Queue Position */
            queue_position: number | null;
            /** Scenarios Total */
            scenarios_total: number;
            /** Scenarios Done */
            scenarios_done: number;
            /** Current Scenario */
            current_scenario: string | null;
            /**
             * Estimated Seconds Left
             * @description About how long a running manual run still needs. Null in every other case.
             */
            estimated_seconds_left: number | null;
            /** Cancel Requested At */
            cancel_requested_at: string | null;
            /** Last Event Seq */
            last_event_seq: number;
            /** Created By User Id */
            created_by_user_id: string | null;
            /**
             * Created At
             * Format: date-time
             */
            created_at: string;
            /** Started At */
            started_at: string | null;
            /** Finished At */
            finished_at: string | null;
        };
        /** RunPage */
        RunPage: {
            /** Items */
            items: components["schemas"]["RunOut"][];
            /** Next Cursor */
            next_cursor: string | null;
        };
        /** RunReport */
        RunReport: {
            /**
             * Run Id
             * Format: uuid
             */
            run_id: string;
            status: components["schemas"]["RunStatus"];
            failure_category: components["schemas"]["FailureCategory"] | null;
            /**
             * Verification Level
             * @enum {string}
             */
            verification_level: "reference_plant" | "specification" | "benchmark_task" | "composed_plant";
            /** Verification Limit */
            verification_limit?: string | null;
            /**
             * Draft Label
             * @constant
             */
            draft_label: "Draft — requires engineer review";
            /**
             * Scripted
             * @description True: the scripted model stood in for a real one. Null: made by an agent before this was recorded (docs/specs/runs.md section 10b).
             */
            scripted: boolean | null;
            program: components["schemas"]["ReportProgram"] | null;
            plant: components["schemas"]["ReportPlant"];
            summary: components["schemas"]["ReportSummary"];
            compile: components["schemas"]["ReportCompile"];
            /** Scenarios */
            scenarios: components["schemas"]["ReportScenario"][];
            /**
             * Provenance
             * @description program_sha256, plant_version, seed, compiler, runtime, simulator_version, sandbox_image, worker_version, timing (docs/specs/runs.md section 6).
             */
            provenance: {
                [key: string]: unknown;
            };
            error: components["schemas"]["ReportError"] | null;
            /**
             * Created At
             * Format: date-time
             */
            created_at: string;
            /** Started At */
            started_at: string | null;
            /** Finished At */
            finished_at: string | null;
        };
        /**
         * RunStatus
         * @enum {string}
         */
        RunStatus: "queued" | "compiling" | "simulating" | "evaluating" | "passed" | "failed" | "cancelled" | "timed_out" | "error";
        "Rung-Input": components["schemas"]["LogicRung-Input"] | components["schemas"]["StRung"];
        "Rung-Output": components["schemas"]["LogicRung-Output"] | components["schemas"]["StRung"];
        /**
         * RungLinesOut
         * @description The ST lines of one rung, from 1, inclusive.
         */
        RungLinesOut: {
            /** Rung */
            rung: string;
            /** Start Line */
            start_line: number;
            /** End Line */
            end_line: number;
        };
        /** RunsUsage */
        RunsUsage: {
            /**
             * Day
             * Format: date
             */
            day: string;
            /** Used Today */
            used_today: number;
            /** Daily Limit */
            daily_limit: number;
            /** Remaining Today */
            remaining_today: number;
            /** Active */
            active: number;
            /** Concurrent Limit */
            concurrent_limit: number;
            /** Long Active */
            long_active: number;
            /** Long Concurrent Limit */
            long_concurrent_limit: number;
            /**
             * Resets At
             * Format: date-time
             */
            resets_at: string;
        };
        /** RuntimeIdentity */
        RuntimeIdentity: {
            /** Version */
            version: string;
            /** Image */
            image: string;
        };
        /** SafetyRuleExpression */
        SafetyRuleExpression: {
            /** Scenario */
            scenario: string;
            /**
             * Expression
             * @description The rule as evaluated in that scenario.
             */
            expression: string;
        };
        /** Scale */
        Scale: {
            /** Raw Min */
            raw_min: number;
            /** Raw Max */
            raw_max: number;
            /** Eng Min */
            eng_min: number;
            /** Eng Max */
            eng_max: number;
        };
        /** Scenario */
        Scenario: {
            /** Id */
            id: string;
            /** Description */
            description: string;
            /** Duration S */
            duration_s: number;
            /**
             * Faults
             * @default []
             */
            faults: string[];
            initial?: components["schemas"]["ScenarioStart"] | null;
            /**
             * Actions
             * @default []
             */
            actions: (components["schemas"]["PressAction"] | components["schemas"]["SetAction"])[];
        };
        /**
         * ScenarioStart
         * @description Starting conditions of one scenario. Its inputs are not operator actions.
         */
        ScenarioStart: {
            /** Inputs */
            inputs?: {
                [key: string]: boolean | number;
            };
            /** Levels L */
            levels_l?: {
                [key: string]: number;
            };
        };
        /** ScenarioSummary */
        ScenarioSummary: {
            /** Id */
            id: string;
            /** Description */
            description: string;
            /** Duration S */
            duration_s: number;
            /** @description Where it starts, when that is not the plant's rest state. */
            initial?: components["schemas"]["ScenarioStart"] | null;
        };
        /** Send */
        Send: {
            /** Revision */
            revision: number;
            /**
             * Plant Id
             * @description Omitted keeps the chosen plant, null means no plant (level 1).
             */
            plant_id?: string | null;
            /** Message */
            message: string;
        };
        /** SensorDriveBind */
        SensorDriveBind: {
            /** Command */
            command: string;
            /** Feedback */
            feedback: string;
        };
        /** SensorFailureFault */
        SensorFailureFault: {
            /** Id */
            id: string;
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            type: "sensor_failure";
            /** Description */
            description: string;
            /**
             * At S
             * @default 0
             */
            at_s: number;
            /** Target */
            target: string;
            /**
             * Reads
             * @enum {string}
             */
            reads: "low" | "high";
        };
        /** Series */
        "Series-Input": {
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            type: "series";
            /** Items */
            items: components["schemas"]["Logic-Input"][];
        };
        /** Series */
        "Series-Output": {
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            type: "series";
            /** Items */
            items: components["schemas"]["Logic-Output"][];
        };
        /** SessionInfo */
        SessionInfo: {
            /**
             * Id
             * Format: uuid
             */
            id: string;
            /**
             * Created At
             * Format: date-time
             */
            created_at: string;
            /**
             * Last Seen At
             * Format: date-time
             */
            last_seen_at: string;
            /**
             * Idle Expires At
             * Format: date-time
             */
            idle_expires_at: string;
            /**
             * Absolute Expires At
             * Format: date-time
             */
            absolute_expires_at: string;
            /** Ip Address */
            ip_address: string | null;
            /** User Agent */
            user_agent: string | null;
            /** Current */
            current: boolean;
        };
        /** SessionList */
        SessionList: {
            /** Items */
            items: components["schemas"]["SessionInfo"][];
        };
        /** SetAction */
        SetAction: {
            /** At S */
            at_s: number;
            /** Set */
            set: string;
            /** Value */
            value: boolean | number;
        };
        /** SettlingTankParams */
        SettlingTankParams: {
            /** Capacity L */
            capacity_l: number;
            /**
             * Initial L
             * @default 0
             */
            initial_l: number;
            /**
             * Inflow Lps
             * @default 0
             */
            inflow_lps: number;
            /**
             * Outflow Lps
             * @default 0
             */
            outflow_lps: number;
            /** Mixed Ntu */
            mixed_ntu: number;
            /** Clear Ntu */
            clear_ntu: number;
            /** Settle Tau S */
            settle_tau_s: number;
            /**
             * Mix Tau S
             * @default 1
             */
            mix_tau_s: number;
            /** Initial Ntu */
            initial_ntu?: number | null;
        };
        /** SettlingTankSpec */
        SettlingTankSpec: {
            /** Id */
            id: string;
            /** Name */
            name?: string | null;
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            type: "settling_tank";
            params: components["schemas"]["SettlingTankParams"];
        };
        /** SignInRequest */
        SignInRequest: {
            /**
             * Email
             * Format: email
             */
            email: string;
            /** Password */
            password: string;
        };
        /** SignInResponse */
        SignInResponse: {
            /**
             * Status
             * @enum {string}
             */
            status: "signed_in" | "mfa_required";
        };
        /** SiteOut */
        SiteOut: {
            /**
             * Site Id
             * @description Null when this instance is not at a rig.
             */
            site_id: string | null;
            /**
             * On Site
             * @description Whether this request comes from the site's machine.
             */
            on_site: boolean;
            /** Target Id */
            target_id: string | null;
        };
        /**
         * SourceKind
         * @description What a program was written in. A ladder is stored with the ST compiled from it.
         * @enum {string}
         */
        SourceKind: "st" | "ladder";
        /** Spending */
        Spending: {
            /**
             * Day
             * Format: date
             */
            day: string;
            /**
             * Organization Id
             * Format: uuid
             */
            organization_id: string;
            /** Provider */
            provider: string;
            /** Model */
            model: string;
            /** Spent Usd */
            spent_usd: number;
            /** Reserved Usd */
            reserved_usd: number;
        };
        /**
         * StRung
         * @description An ST block: analog scaling and maths only (ADR-0005).
         */
        StRung: {
            /** Id */
            id: string;
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            kind: "st";
            /** Comment */
            comment: string;
            /** St */
            st: string;
        };
        /** StaffInfo */
        StaffInfo: {
            /**
             * User Id
             * Format: uuid
             */
            user_id: string;
            /** Email */
            email: string;
            role: components["schemas"]["PlatformRole"];
            /**
             * Granted At
             * Format: date-time
             */
            granted_at: string;
        };
        /** StaffMembership */
        StaffMembership: {
            /**
             * User Id
             * Format: uuid
             */
            user_id: string;
            /**
             * Organization Id
             * Format: uuid
             */
            organization_id: string;
            /** Name */
            name: string;
            /** Role */
            role: string;
        };
        /** StaffSessionInfo */
        StaffSessionInfo: {
            /** Ip Address */
            ip_address: string | null;
            /** User Agent */
            user_agent: string | null;
            /**
             * Last Seen At
             * Format: date-time
             */
            last_seen_at: string;
        };
        /** StageOutcome */
        StageOutcome: {
            visible: components["schemas"]["Part"];
            held_out: components["schemas"]["Part"];
        };
        /** StageOutcomes */
        StageOutcomes: {
            first_answer: components["schemas"]["StageOutcome"];
            validated: components["schemas"]["StageOutcome"];
            repaired: components["schemas"]["StageOutcome"];
            structured_text: components["schemas"]["StageOutcome"];
        };
        /** StageSummary */
        StageSummary: {
            /**
             * Stage
             * @enum {string}
             */
            stage: "first_answer" | "validated" | "repaired" | "structured_text";
            /** @description The headline. */
            held_out: components["schemas"]["Rate"];
            visible: components["schemas"]["Rate"];
            compiled: components["schemas"]["Rate"];
            /** @description Visible scenarios with a fault. */
            fault_scenarios: components["schemas"]["Rate"];
            /** Reasons Visible */
            reasons_visible: {
                [key: string]: number;
            };
            /** Reasons Held Out */
            reasons_held_out: {
                [key: string]: number;
            };
        };
        /** State */
        State: {
            /** Revision */
            revision: number;
            draft: components["schemas"]["IOSpec"] | null;
            /** Plant Id */
            plant_id: string | null;
            /** Messages */
            messages: components["schemas"]["Turn"][];
            /** Versions */
            versions: components["schemas"]["Version"][];
        };
        /** Statistics */
        Statistics: {
            estimates: components["schemas"]["Estimates"];
            /** Distributions */
            distributions: {
                [key: string]: components["schemas"]["Distribution"];
            };
        };
        /**
         * StopReason
         * @enum {string}
         */
        StopReason: "member" | "withdrawn" | "replaced";
        /** StuckSensorFault */
        StuckSensorFault: {
            /** Id */
            id: string;
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            type: "stuck_sensor";
            /** Description */
            description: string;
            /**
             * At S
             * @default 0
             */
            at_s: number;
            /** Target */
            target: string;
            /** Value */
            value: boolean | number;
        };
        /** Summary */
        Summary: {
            /**
             * Version
             * @default 1
             * @constant
             */
            version: 1;
            /**
             * Benchmark Id
             * Format: uuid
             */
            benchmark_id: string;
            task_set: components["schemas"]["TaskSetInfo"];
            model: components["schemas"]["ModelInfo"];
            environment: components["schemas"]["Environment"] | null;
            /** Seed */
            seed: number;
            /** Repeats */
            repeats: number;
            /**
             * Scored
             * @description Task repeats that were scored.
             */
            scored: number;
            /**
             * Planned
             * @description Tasks times repeats.
             */
            planned: number;
            /**
             * Descriptive Only
             * @description True with one repeat: the numbers describe this run and prove no difference.
             */
            descriptive_only: boolean;
            /**
             * Not Publishable
             * @description Why this cannot be published; empty if it can.
             */
            not_publishable: string[];
            /**
             * Started At
             * Format: date-time
             */
            started_at: string;
            /** Finished At */
            finished_at: string | null;
            /** Stages */
            stages: components["schemas"]["StageSummary"][];
            /** Comparisons */
            comparisons: components["schemas"]["Comparison"][];
            effort: components["schemas"]["Effort"];
            /** Dropped */
            dropped: components["schemas"]["Dropped"][];
            /** Tasks */
            tasks: components["schemas"]["TaskResult"][];
            statistics?: components["schemas"]["Statistics"] | null;
        };
        /**
         * SummaryDetail
         * @description ``GET /v1/benchmark/summaries/{summary_id}``.
         */
        SummaryDetail: {
            /**
             * Id
             * Format: uuid
             */
            id: string;
            /**
             * Published At
             * Format: date-time
             */
            published_at: string;
            summary: components["schemas"]["Summary"];
        };
        /** SummaryItem */
        SummaryItem: {
            /**
             * Id
             * Format: uuid
             */
            id: string;
            /**
             * Published At
             * Format: date-time
             */
            published_at: string;
            task_set: components["schemas"]["TaskSetInfo"];
            /** Provider */
            provider: string;
            /** Model */
            model: string;
            /** Repeats */
            repeats: number;
            /** Scored */
            scored: number;
            /** Planned */
            planned: number;
            /** Descriptive Only */
            descriptive_only: boolean;
            /** Stages */
            stages: components["schemas"]["StageSummary"][];
        };
        /** SummaryList */
        SummaryList: {
            /** Items */
            items: components["schemas"]["SummaryItem"][];
        };
        /** Switch */
        Switch: {
            /** Reason */
            reason: string;
            /** Confirmation */
            confirmation: string;
            /** Paused */
            paused: boolean;
        };
        /** Switches */
        Switches: {
            /** Ai Paused */
            ai_paused: boolean;
            /** Runs Paused */
            runs_paused: boolean;
        };
        /**
         * Table
         * @description The four Modbus tables (ADR-0004).
         * @enum {string}
         */
        Table: "discrete_inputs" | "coils" | "input_registers" | "holding_registers";
        /** TankParams */
        TankParams: {
            /** Capacity L */
            capacity_l: number;
            /**
             * Initial L
             * @default 0
             */
            initial_l: number;
            /**
             * Inflow Lps
             * @default 0
             */
            inflow_lps: number;
            /**
             * Outflow Lps
             * @default 0
             */
            outflow_lps: number;
        };
        /** TankSpec */
        TankSpec: {
            /** Id */
            id: string;
            /** Name */
            name?: string | null;
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            type: "tank";
            params: components["schemas"]["TankParams"];
        };
        /** TargetIn */
        TargetIn: {
            /**
             * Profile
             * @description A target profile (`schemas/target-profile.schema.json`).
             */
            profile: {
                [key: string]: unknown;
            };
        };
        /** TargetItem */
        TargetItem: {
            /**
             * Id
             * Format: uuid
             */
            id: string;
            /**
             * Organization Id
             * Format: uuid
             */
            organization_id: string;
            /** Site Id */
            site_id: string;
            /** Runtime */
            runtime: string | null;
            /** Board */
            board: string | null;
            /** Program Status */
            program_status: string | null;
            /** Checked At */
            checked_at: string | null;
        };
        /** TargetOut */
        TargetOut: {
            /**
             * Id
             * Format: uuid
             */
            id: string;
            /** Site Id */
            site_id: string;
            /** Version */
            version: number;
            /** Profile */
            profile: {
                [key: string]: unknown;
            };
            /** Profile Sha256 */
            profile_sha256: string;
            /**
             * Blank Values
             * @description Values the circuit has not fixed yet.
             */
            blank_values: string[];
            /**
             * Created At
             * Format: date-time
             */
            created_at: string;
            changed_by: components["schemas"]["Person"];
        };
        /** TargetPage */
        TargetPage: {
            /** Items */
            items: components["schemas"]["TargetOut"][];
            /** Next Cursor */
            next_cursor: string | null;
        };
        /** TargetStatusOut */
        TargetStatusOut: {
            /** Checked At */
            checked_at: string | null;
            /**
             * Stale
             * @description True after 20 seconds without news from the site worker.
             */
            stale: boolean;
            /** Runtime */
            runtime: ("running" | "stopped" | "fault" | "unreachable") | null;
            /**
             * Program
             * @enum {string}
             */
            program: "deployed" | "cleared" | "other" | "unknown";
            /**
             * Board
             * @enum {string}
             */
            board: "ok" | "no_signal" | "unknown";
            /** Runtime Version */
            runtime_version: string | null;
            /** Board Type */
            board_type: string;
        };
        /** TaskResult */
        TaskResult: {
            /** Id */
            id: string;
            /** Title */
            title: string;
            /** Level */
            level: number;
            /** Plant */
            plant: string;
            /**
             * Verification Method
             * @default reference_plant
             * @enum {string}
             */
            verification_method: "specification" | "composed_plant" | "reference_plant";
            /**
             * Results
             * @description The scored repeats; dropped ones are not here.
             */
            results: components["schemas"]["RepeatResult"][];
        };
        /** TaskSetInfo */
        TaskSetInfo: {
            /** Version */
            version: string;
            /** Sha256 */
            sha256: string;
            /** Tasks */
            tasks: number;
        };
        /** Timer */
        Timer: {
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            type: "tof" | "ton" | "tp";
            /** Name */
            name: string;
            /**
             * Preset Ms
             * @description Milliseconds, or the name of a time.
             */
            preset_ms: number | string;
        };
        /** Timing */
        Timing: {
            /**
             * Step Ms
             * @default 50
             */
            step_ms: number;
            /**
             * Scan Ms
             * @default 20
             */
            scan_ms: number;
            /**
             * Poll Ms
             * @default 20
             */
            poll_ms: number;
            /**
             * Startup S
             * @default 2
             */
            startup_s: number;
        };
        /** TokenRequest */
        TokenRequest: {
            /** Token */
            token: string;
        };
        /** ToolIdentity */
        ToolIdentity: {
            /** Name */
            name: string;
            /** Version */
            version: string;
        };
        /** ToolchainComponent */
        ToolchainComponent: {
            /** Name */
            name: string;
            /** Version */
            version: string;
            /**
             * Image
             * @description The pinned container image.
             */
            image: string;
        };
        /** ToolchainInfo */
        ToolchainInfo: {
            compiler: components["schemas"]["ToolchainComponent"];
            runtime: components["schemas"]["ToolchainComponent"];
        };
        /** TotpSetupResponse */
        TotpSetupResponse: {
            /**
             * Secret
             * @description Base32 secret, for manual entry.
             */
            secret: string;
            /**
             * Otpauth Uri
             * @description For a QR code in authenticator apps.
             */
            otpauth_uri: string;
        };
        /**
         * Trace
         * @description One scenario run (`trace.v1`).
         */
        Trace: {
            /**
             * Version
             * @default 1
             * @constant
             */
            version: 1;
            plant: components["schemas"]["TracePlant"];
            /** Scenario */
            scenario: string;
            /** Faults */
            faults: string[];
            /** Step Ms */
            step_ms: number;
            /** Duration Ms */
            duration_ms: number;
            /** T Ms */
            t_ms: number[];
            /** Signals */
            signals: components["schemas"]["TraceSignal"][];
            /** Events */
            events: (components["schemas"]["ActionEvent"] | components["schemas"]["FaultEvent"])[];
            /** Assertions */
            assertions: components["schemas"]["AssertionResult"][];
            /**
             * Outcome
             * @enum {string}
             */
            outcome: "passed" | "failed";
            provenance: components["schemas"]["Provenance"];
            stats: components["schemas"]["TraceStats"];
        };
        /** TraceFailure */
        TraceFailure: {
            /** Start Ms */
            start_ms: number;
            /**
             * End Ms
             * @description Exclusive.
             */
            end_ms: number;
            /** Message */
            message: string;
        };
        /** TracePlant */
        TracePlant: {
            /** Id */
            id: string;
            /**
             * Version
             * @description The plant's version hash, `sha256:` + 64 hex digits.
             */
            version: string;
        };
        /** TraceSignal */
        TraceSignal: {
            /**
             * Name
             * @description An I/O tag, or `<component>.<state>` for plant state.
             */
            name: string;
            /**
             * Kind
             * @enum {string}
             */
            kind: "input" | "output" | "state";
            /**
             * Type
             * @enum {string}
             */
            type: "BOOL" | "INT" | "REAL";
            /**
             * Source
             * @enum {string}
             */
            source: "operator" | "plant" | "plc";
            /** Iec Location */
            iec_location: string | null;
            /** Unit */
            unit: string | null;
            /**
             * Faulted
             * @description True when an active fault overrides or freezes it.
             */
            faulted: boolean;
            /**
             * Actual Signal
             * @description On a faulted signal, the state signal that carries what it should have read (trace-format.md §7); null otherwise.
             */
            actual_signal?: string | null;
            /**
             * Values
             * @description One value per entry of `t_ms`.
             */
            values: (boolean | number)[];
        };
        /** TraceStats */
        TraceStats: {
            /** Modbus Requests */
            modbus_requests: number;
            /** Late Steps */
            late_steps: number;
            /**
             * Scan Count
             * @description Null: Runtime v4 does not expose a scan count.
             */
            scan_count: number | null;
        };
        /** TraceTiming */
        TraceTiming: {
            /** Step Ms */
            step_ms: number;
            /** Scan Ms */
            scan_ms: number;
            /** Poll Ms */
            poll_ms: number;
            /** Estop Budget Ms */
            estop_budget_ms: number;
        };
        /** TurbiditySensorParams */
        TurbiditySensorParams: {
            /** Tank */
            tank: string;
            /**
             * Noise Ntu
             * @default 0
             */
            noise_ntu: number;
        };
        /** TurbiditySensorSpec */
        TurbiditySensorSpec: {
            /** Id */
            id: string;
            /** Name */
            name?: string | null;
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            type: "turbidity_sensor";
            params: components["schemas"]["TurbiditySensorParams"];
            bind: components["schemas"]["OutputBind"];
        };
        /** Turn */
        Turn: {
            /**
             * Role
             * @enum {string}
             */
            role: "user" | "assistant";
            /** Text */
            text: string;
            /**
             * Created At
             * Format: date-time
             */
            created_at: string;
        };
        /** UpCounter */
        "UpCounter-Input": {
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            type: "ctu";
            /** Name */
            name: string;
            /** Preset */
            preset: number;
            reset: components["schemas"]["Logic-Input"];
        };
        /** UpCounter */
        "UpCounter-Output": {
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            type: "ctu";
            /** Name */
            name: string;
            /** Preset */
            preset: number;
            reset: components["schemas"]["Logic-Output"];
        };
        /**
         * UsageKey
         * @enum {string}
         */
        UsageKey: "runs.concurrent" | "runs.daily" | "runs.long_concurrent";
        /** UsageOut */
        UsageOut: {
            runs: components["schemas"]["RunsUsage"];
            /** Ai */
            ai: {
                [key: string]: number;
            };
        };
        /** UsageReport */
        UsageReport: {
            budget: components["schemas"]["BudgetInfo"];
            /** Items */
            items: components["schemas"]["Spending"][];
        };
        /** UserCounts */
        UserCounts: {
            /** Total */
            total: number;
            /** Verified */
            verified: number;
            /** Active 7D */
            active_7d: number;
            /** Active 30D */
            active_30d: number;
            /** Suspended */
            suspended: number;
        };
        /** UserDetail */
        UserDetail: {
            /**
             * Id
             * Format: uuid
             */
            id: string;
            /** Email */
            email: string;
            /** Display Name */
            display_name: string;
            /**
             * Created At
             * Format: date-time
             */
            created_at: string;
            /** Email Verified At */
            email_verified_at: string | null;
            /** Suspended At */
            suspended_at: string | null;
            /** Suspension Reason */
            suspension_reason: string | null;
            /** Mfa Enabled */
            mfa_enabled: boolean;
            /** Deletion Pending */
            deletion_pending: boolean;
            /** Recovery Pending */
            recovery_pending: boolean;
            /** Last Activity */
            last_activity: string | null;
            /** Sessions */
            sessions: components["schemas"]["StaffSessionInfo"][];
            /** Session Count */
            session_count: number;
            /** Memberships */
            memberships: components["schemas"]["StaffMembership"][];
            /** Overrides */
            overrides: {
                [key: string]: number;
            };
            /** Month Usd */
            month_usd: number;
            /** Recent Audit */
            recent_audit: components["schemas"]["AuditItem"][];
        };
        /** UserInfo */
        UserInfo: {
            /**
             * Id
             * Format: uuid
             */
            id: string;
            /** Email */
            email: string;
            /** Display Name */
            display_name: string;
            /** Email Verified */
            email_verified: boolean;
            /** Mfa Enabled */
            mfa_enabled: boolean;
            /**
             * Created At
             * Format: date-time
             */
            created_at: string;
        };
        /**
         * ValveParams
         * @description ``tank`` is the tank the valve feeds, ``from`` the one it drains: exactly one is set.
         */
        ValveParams: {
            /** Flow Lps */
            flow_lps: number;
            /** Tank */
            tank?: string | null;
            /** From */
            from?: string | null;
            /**
             * Travel S
             * @default 0
             */
            travel_s: number;
        };
        /** ValveSpec */
        ValveSpec: {
            /** Id */
            id: string;
            /** Name */
            name?: string | null;
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            type: "valve";
            params: components["schemas"]["ValveParams"];
            bind: components["schemas"]["CommandBind"];
        };
        /**
         * VerificationLevel
         * @description What the program was verified against (docs/specs/runs.md section 6).
         * @enum {string}
         */
        VerificationLevel: "reference_plant" | "specification" | "composed_plant" | "benchmark_task";
        /** Version */
        Version: {
            /**
             * Id
             * Format: uuid
             */
            id: string;
            spec: components["schemas"]["IOSpec"];
            /** Plant Id */
            plant_id: string | null;
            /**
             * Created At
             * Format: date-time
             */
            created_at: string;
        };
        /** _Model */
        _Model: Record<string, never>;
    };
    responses: never;
    parameters: never;
    requestBodies: never;
    headers: never;
    pathItems: never;
}
export type $defs = Record<string, never>;
export interface operations {
    health_health_get: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HealthResponse"];
                };
            };
            /** @description Validation error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Error (see docs/specs/api-conventions.md) */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    ready_ready_get: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ReadyResponse"];
                };
            };
            /** @description Validation error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description A dependency is not reachable */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Error (see docs/specs/api-conventions.md) */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    register_v1_auth_register_post: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["RegisterRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            202: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Accepted"];
                };
            };
            /** @description The link is invalid or has expired (`invalid_token`) */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not allowed: role, unverified email, step-up needed, or untrusted origin */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Invalid input, including password rules */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too many attempts; see Retry-After */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Error (see docs/specs/api-conventions.md) */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    verify_email_v1_auth_email_verification_post: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["TokenRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description The link is invalid or has expired (`invalid_token`) */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Validation error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too many attempts; see Retry-After */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Error (see docs/specs/api-conventions.md) */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    resend_verification_v1_auth_email_verification_resend_post: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            202: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Accepted"];
                };
            };
            /** @description Not signed in, or wrong credentials (`unauthorized`, `invalid_credentials`) */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Validation error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too many attempts; see Retry-After */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Error (see docs/specs/api-conventions.md) */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    sign_in_v1_auth_sign_in_post: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["SignInRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["SignInResponse"];
                };
            };
            /** @description Not signed in, or wrong credentials (`unauthorized`, `invalid_credentials`) */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not allowed: role, unverified email, step-up needed, or untrusted origin */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Invalid input, including password rules */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too many attempts; see Retry-After */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Error (see docs/specs/api-conventions.md) */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    sign_in_mfa_v1_auth_sign_in_mfa_post: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["MfaSignInRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["SignInResponse"];
                };
            };
            /** @description Not signed in, or wrong credentials (`unauthorized`, `invalid_credentials`) */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Invalid input, including password rules */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too many attempts; see Retry-After */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Error (see docs/specs/api-conventions.md) */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    sign_out_v1_auth_sign_out_post: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description Validation error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Error (see docs/specs/api-conventions.md) */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    request_password_reset_v1_auth_password_reset_post: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["PasswordResetRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            202: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Accepted"];
                };
            };
            /** @description Invalid input, including password rules */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too many attempts; see Retry-After */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Error (see docs/specs/api-conventions.md) */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    confirm_password_reset_v1_auth_password_reset_confirm_post: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["PasswordResetConfirm"];
            };
        };
        responses: {
            /** @description Successful Response */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description The link is invalid or has expired (`invalid_token`) */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Invalid input, including password rules */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too many attempts; see Retry-After */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Error (see docs/specs/api-conventions.md) */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    change_password_v1_auth_password_post: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["PasswordChange"];
            };
        };
        responses: {
            /** @description Successful Response */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description Not signed in, or wrong credentials (`unauthorized`, `invalid_credentials`) */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Invalid input, including password rules */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too many attempts; see Retry-After */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Error (see docs/specs/api-conventions.md) */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    reauthenticate_v1_auth_reauthenticate_post: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ReauthenticateRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description Not signed in, or wrong credentials (`unauthorized`, `invalid_credentials`) */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Invalid input, including password rules */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too many attempts; see Retry-After */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Error (see docs/specs/api-conventions.md) */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    list_sessions_v1_auth_sessions_get: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["SessionList"];
                };
            };
            /** @description Not signed in, or wrong credentials (`unauthorized`, `invalid_credentials`) */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Validation error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Error (see docs/specs/api-conventions.md) */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    revoke_session_v1_auth_sessions__session_id__delete: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                session_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description Not signed in, or wrong credentials (`unauthorized`, `invalid_credentials`) */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not allowed: role, unverified email, step-up needed, or untrusted origin */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not found (also: another organisation's resource) */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Validation error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Error (see docs/specs/api-conventions.md) */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    revoke_other_sessions_v1_auth_sessions_revoke_others_post: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description Not signed in, or wrong credentials (`unauthorized`, `invalid_credentials`) */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not allowed: role, unverified email, step-up needed, or untrusted origin */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Validation error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Error (see docs/specs/api-conventions.md) */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    mfa_status_v1_auth_mfa_get: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["MfaStatus"];
                };
            };
            /** @description Not signed in, or wrong credentials (`unauthorized`, `invalid_credentials`) */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Validation error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Error (see docs/specs/api-conventions.md) */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    mfa_totp_setup_v1_auth_mfa_totp_setup_post: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["TotpSetupResponse"];
                };
            };
            /** @description Not signed in, or wrong credentials (`unauthorized`, `invalid_credentials`) */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not allowed: role, unverified email, step-up needed, or untrusted origin */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Conflicts with the current state */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Validation error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Error (see docs/specs/api-conventions.md) */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    mfa_totp_confirm_v1_auth_mfa_totp_confirm_post: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["CodeRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["RecoveryCodes"];
                };
            };
            /** @description Not signed in, or wrong credentials (`unauthorized`, `invalid_credentials`) */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not allowed: role, unverified email, step-up needed, or untrusted origin */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Conflicts with the current state */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Invalid input, including password rules */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Error (see docs/specs/api-conventions.md) */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    mfa_totp_disable_v1_auth_mfa_totp_delete: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description Not signed in, or wrong credentials (`unauthorized`, `invalid_credentials`) */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not allowed: role, unverified email, step-up needed, or untrusted origin */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Conflicts with the current state */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Validation error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Error (see docs/specs/api-conventions.md) */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    mfa_regenerate_recovery_codes_v1_auth_mfa_recovery_codes_post: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["RecoveryCodes"];
                };
            };
            /** @description Not signed in, or wrong credentials (`unauthorized`, `invalid_credentials`) */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not allowed: role, unverified email, step-up needed, or untrusted origin */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Conflicts with the current state */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Validation error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Error (see docs/specs/api-conventions.md) */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    confirm_recovery_v1_auth_mfa_reset_confirm_post: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["RecoveryProof"];
            };
        };
        responses: {
            /** @description Successful Response */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description The link is invalid or has expired (`invalid_token`) */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not signed in, or wrong credentials (`unauthorized`, `invalid_credentials`) */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Invalid input, including password rules */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too many attempts; see Retry-After */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Error (see docs/specs/api-conventions.md) */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    cancel_recovery_v1_auth_mfa_reset_cancel_post: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["TokenRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description The link is invalid or has expired (`invalid_token`) */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Invalid input, including password rules */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too many attempts; see Retry-After */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Error (see docs/specs/api-conventions.md) */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    cancel_account_deletion_v1_auth_deletion_cancel_post: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["TokenRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description The link is invalid or has expired (`invalid_token`) */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Invalid input, including password rules */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too many attempts; see Retry-After */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Error (see docs/specs/api-conventions.md) */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    export_v1_me_export_get: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/zip": string;
                };
            };
            /** @description Not signed in, or wrong credentials (`unauthorized`, `invalid_credentials`) */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not allowed: role, unverified email, step-up needed, or untrusted origin */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Validation error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too many attempts; see Retry-After */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Error (see docs/specs/api-conventions.md) */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    terms_history_v1_me_terms_get: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PolicyStatus"][];
                };
            };
            /** @description Not signed in, or wrong credentials (`unauthorized`, `invalid_credentials`) */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Validation error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Error (see docs/specs/api-conventions.md) */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    accept_terms_v1_me_terms_post: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["PolicyVersions"];
            };
        };
        responses: {
            /** @description Successful Response */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description Not signed in, or wrong credentials (`unauthorized`, `invalid_credentials`) */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not allowed: role, unverified email, step-up needed, or untrusted origin */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Conflicts with the current state */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Invalid input, including password rules */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Error (see docs/specs/api-conventions.md) */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    get_me_v1_me_get: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Me"];
                };
            };
            /** @description Not signed in, or wrong credentials (`unauthorized`, `invalid_credentials`) */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Validation error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Error (see docs/specs/api-conventions.md) */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    request_deletion_v1_me_delete: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description Not signed in, or wrong credentials (`unauthorized`, `invalid_credentials`) */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not allowed: role, unverified email, step-up needed, or untrusted origin */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Conflicts with the current state */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Validation error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Error (see docs/specs/api-conventions.md) */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    update_me_v1_me_patch: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["MeUpdate"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Me"];
                };
            };
            /** @description Not signed in, or wrong credentials (`unauthorized`, `invalid_credentials`) */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Invalid input, including password rules */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Error (see docs/specs/api-conventions.md) */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    overview_v1_admin_overview_get: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Overview"];
                };
            };
            /** @description Not signed in, or wrong credentials (`unauthorized`, `invalid_credentials`) */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not allowed: role, unverified email, step-up needed, or untrusted origin */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not found (also: another organisation's resource) */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Conflicts with the current state */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Invalid input, including password rules */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too many attempts; see Retry-After */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Error (see docs/specs/api-conventions.md) */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    staff_v1_admin_staff_get: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["StaffInfo"][];
                };
            };
            /** @description Not signed in, or wrong credentials (`unauthorized`, `invalid_credentials`) */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not allowed: role, unverified email, step-up needed, or untrusted origin */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not found (also: another organisation's resource) */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Conflicts with the current state */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Invalid input, including password rules */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too many attempts; see Retry-After */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Error (see docs/specs/api-conventions.md) */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    users_v1_admin_users_get: {
        parameters: {
            query?: {
                q?: string | null;
                status?: ("active" | "suspended" | "unverified") | null;
                limit?: number;
                cursor?: string | null;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Page_Customer_"];
                };
            };
            /** @description Not signed in, or wrong credentials (`unauthorized`, `invalid_credentials`) */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not allowed: role, unverified email, step-up needed, or untrusted origin */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not found (also: another organisation's resource) */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Conflicts with the current state */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Invalid input, including password rules */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too many attempts; see Retry-After */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Error (see docs/specs/api-conventions.md) */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    user_v1_admin_users__user_id__get: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                user_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["UserDetail"];
                };
            };
            /** @description Not signed in, or wrong credentials (`unauthorized`, `invalid_credentials`) */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not allowed: role, unverified email, step-up needed, or untrusted origin */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not found (also: another organisation's resource) */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Conflicts with the current state */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Invalid input, including password rules */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too many attempts; see Retry-After */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Error (see docs/specs/api-conventions.md) */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    user_suspend_v1_admin_users__user_id__suspend_post: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                user_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["Reason"];
            };
        };
        responses: {
            /** @description Successful Response */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description Not signed in, or wrong credentials (`unauthorized`, `invalid_credentials`) */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not allowed: role, unverified email, step-up needed, or untrusted origin */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not found (also: another organisation's resource) */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Conflicts with the current state */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Invalid input, including password rules */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too many attempts; see Retry-After */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Error (see docs/specs/api-conventions.md) */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    user_restore_v1_admin_users__user_id__reactivate_post: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                user_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["Reason"];
            };
        };
        responses: {
            /** @description Successful Response */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description Not signed in, or wrong credentials (`unauthorized`, `invalid_credentials`) */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not allowed: role, unverified email, step-up needed, or untrusted origin */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not found (also: another organisation's resource) */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Conflicts with the current state */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Invalid input, including password rules */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too many attempts; see Retry-After */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Error (see docs/specs/api-conventions.md) */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    user_logout_v1_admin_users__user_id__sessions_revoke_post: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                user_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["Reason"];
            };
        };
        responses: {
            /** @description Successful Response */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description Not signed in, or wrong credentials (`unauthorized`, `invalid_credentials`) */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not allowed: role, unverified email, step-up needed, or untrusted origin */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not found (also: another organisation's resource) */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Conflicts with the current state */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Invalid input, including password rules */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too many attempts; see Retry-After */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Error (see docs/specs/api-conventions.md) */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    user_verify_v1_admin_users__user_id__verification_email_post: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                user_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["Reason"];
            };
        };
        responses: {
            /** @description Successful Response */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description Not signed in, or wrong credentials (`unauthorized`, `invalid_credentials`) */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not allowed: role, unverified email, step-up needed, or untrusted origin */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not found (also: another organisation's resource) */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Conflicts with the current state */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Invalid input, including password rules */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too many attempts; see Retry-After */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Error (see docs/specs/api-conventions.md) */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    user_password_v1_admin_users__user_id__password_reset_email_post: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                user_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["Reason"];
            };
        };
        responses: {
            /** @description Successful Response */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description Not signed in, or wrong credentials (`unauthorized`, `invalid_credentials`) */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not allowed: role, unverified email, step-up needed, or untrusted origin */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not found (also: another organisation's resource) */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Conflicts with the current state */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Invalid input, including password rules */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too many attempts; see Retry-After */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Error (see docs/specs/api-conventions.md) */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    user_start_v1_admin_users__user_id__mfa_reset_post: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                user_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["Reason"];
            };
        };
        responses: {
            /** @description Successful Response */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description Not signed in, or wrong credentials (`unauthorized`, `invalid_credentials`) */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not allowed: role, unverified email, step-up needed, or untrusted origin */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not found (also: another organisation's resource) */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Conflicts with the current state */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Invalid input, including password rules */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too many attempts; see Retry-After */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Error (see docs/specs/api-conventions.md) */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    user_cancel_v1_admin_users__user_id__mfa_reset_delete: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                user_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["Reason"];
            };
        };
        responses: {
            /** @description Successful Response */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description Not signed in, or wrong credentials (`unauthorized`, `invalid_credentials`) */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not allowed: role, unverified email, step-up needed, or untrusted origin */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not found (also: another organisation's resource) */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Conflicts with the current state */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Invalid input, including password rules */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too many attempts; see Retry-After */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Error (see docs/specs/api-conventions.md) */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    user_limit_v1_admin_users__user_id__limits_put: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                user_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["LimitChange"];
            };
        };
        responses: {
            /** @description Successful Response */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description Not signed in, or wrong credentials (`unauthorized`, `invalid_credentials`) */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not allowed: role, unverified email, step-up needed, or untrusted origin */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not found (also: another organisation's resource) */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Conflicts with the current state */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Invalid input, including password rules */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too many attempts; see Retry-After */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Error (see docs/specs/api-conventions.md) */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    organizations_v1_admin_organizations_get: {
        parameters: {
            query?: {
                q?: string | null;
                limit?: number;
                cursor?: string | null;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Page_OrgItem_"];
                };
            };
            /** @description Not signed in, or wrong credentials (`unauthorized`, `invalid_credentials`) */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not allowed: role, unverified email, step-up needed, or untrusted origin */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not found (also: another organisation's resource) */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Conflicts with the current state */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Invalid input, including password rules */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too many attempts; see Retry-After */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Error (see docs/specs/api-conventions.md) */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    organization_v1_admin_organizations__organization_id__get: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organization_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["OrgDetail"];
                };
            };
            /** @description Not signed in, or wrong credentials (`unauthorized`, `invalid_credentials`) */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not allowed: role, unverified email, step-up needed, or untrusted origin */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not found (also: another organisation's resource) */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Conflicts with the current state */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Invalid input, including password rules */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too many attempts; see Retry-After */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Error (see docs/specs/api-conventions.md) */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    suspend_organization_v1_admin_organizations__organization_id__suspend_post: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organization_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["Reason"];
            };
        };
        responses: {
            /** @description Successful Response */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description Not signed in, or wrong credentials (`unauthorized`, `invalid_credentials`) */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not allowed: role, unverified email, step-up needed, or untrusted origin */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not found (also: another organisation's resource) */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Conflicts with the current state */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Invalid input, including password rules */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too many attempts; see Retry-After */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Error (see docs/specs/api-conventions.md) */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    restore_organization_v1_admin_organizations__organization_id__reactivate_post: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organization_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["Reason"];
            };
        };
        responses: {
            /** @description Successful Response */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description Not signed in, or wrong credentials (`unauthorized`, `invalid_credentials`) */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not allowed: role, unverified email, step-up needed, or untrusted origin */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not found (also: another organisation's resource) */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Conflicts with the current state */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Invalid input, including password rules */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too many attempts; see Retry-After */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Error (see docs/specs/api-conventions.md) */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    organization_limit_v1_admin_organizations__organization_id__limits_put: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organization_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["LimitChange"];
            };
        };
        responses: {
            /** @description Successful Response */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description Not signed in, or wrong credentials (`unauthorized`, `invalid_credentials`) */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not allowed: role, unverified email, step-up needed, or untrusted origin */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not found (also: another organisation's resource) */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Conflicts with the current state */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Invalid input, including password rules */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too many attempts; see Retry-After */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Error (see docs/specs/api-conventions.md) */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    list_runs_v1_admin_runs_get: {
        parameters: {
            query?: {
                limit?: number;
                cursor?: string | null;
                status?: components["schemas"]["RunStatus"] | null;
                organization_id?: string | null;
                mode?: components["schemas"]["RunMode"] | null;
                since?: string | null;
                until?: string | null;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Page_RunInfo_"];
                };
            };
            /** @description Not signed in, or wrong credentials (`unauthorized`, `invalid_credentials`) */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not allowed: role, unverified email, step-up needed, or untrusted origin */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not found (also: another organisation's resource) */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Conflicts with the current state */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Invalid input, including password rules */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too many attempts; see Retry-After */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Error (see docs/specs/api-conventions.md) */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    run_v1_admin_runs__run_id__get: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                run_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["RunDetail"];
                };
            };
            /** @description Not signed in, or wrong credentials (`unauthorized`, `invalid_credentials`) */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not allowed: role, unverified email, step-up needed, or untrusted origin */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not found (also: another organisation's resource) */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Conflicts with the current state */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Invalid input, including password rules */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too many attempts; see Retry-After */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Error (see docs/specs/api-conventions.md) */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    cancel_v1_admin_runs__run_id__cancel_post: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                run_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["Reason"];
            };
        };
        responses: {
            /** @description Successful Response */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description Not signed in, or wrong credentials (`unauthorized`, `invalid_credentials`) */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not allowed: role, unverified email, step-up needed, or untrusted origin */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not found (also: another organisation's resource) */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Conflicts with the current state */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Invalid input, including password rules */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too many attempts; see Retry-After */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Error (see docs/specs/api-conventions.md) */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    report_v1_admin_usage_get: {
        parameters: {
            query?: {
                month?: string | null;
                organization_id?: string | null;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["UsageReport"];
                };
            };
            /** @description Not signed in, or wrong credentials (`unauthorized`, `invalid_credentials`) */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not allowed: role, unverified email, step-up needed, or untrusted origin */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not found (also: another organisation's resource) */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Conflicts with the current state */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Invalid input, including password rules */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too many attempts; see Retry-After */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Error (see docs/specs/api-conventions.md) */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    budget_v1_admin_usage_budget_put: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["BudgetChange"];
            };
        };
        responses: {
            /** @description Successful Response */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description Not signed in, or wrong credentials (`unauthorized`, `invalid_credentials`) */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not allowed: role, unverified email, step-up needed, or untrusted origin */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not found (also: another organisation's resource) */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Conflicts with the current state */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Invalid input, including password rules */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too many attempts; see Retry-After */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Error (see docs/specs/api-conventions.md) */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    switches_v1_admin_switches_get: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Switches"];
                };
            };
            /** @description Not signed in, or wrong credentials (`unauthorized`, `invalid_credentials`) */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not allowed: role, unverified email, step-up needed, or untrusted origin */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not found (also: another organisation's resource) */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Conflicts with the current state */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Invalid input, including password rules */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too many attempts; see Retry-After */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Error (see docs/specs/api-conventions.md) */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    change_switch_v1_admin_switches__switch__put: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                switch: "ai" | "runs";
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["Switch"];
            };
        };
        responses: {
            /** @description Successful Response */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description Not signed in, or wrong credentials (`unauthorized`, `invalid_credentials`) */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not allowed: role, unverified email, step-up needed, or untrusted origin */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not found (also: another organisation's resource) */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Conflicts with the current state */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Invalid input, including password rules */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too many attempts; see Retry-After */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Error (see docs/specs/api-conventions.md) */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    revoke_all_v1_admin_sessions_revoke_all_post: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["Confirm"];
            };
        };
        responses: {
            /** @description Successful Response */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description Not signed in, or wrong credentials (`unauthorized`, `invalid_credentials`) */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not allowed: role, unverified email, step-up needed, or untrusted origin */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not found (also: another organisation's resource) */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Conflicts with the current state */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Invalid input, including password rules */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too many attempts; see Retry-After */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Error (see docs/specs/api-conventions.md) */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    registration_v1_admin_registration_get: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Registration"];
                };
            };
            /** @description Not signed in, or wrong credentials (`unauthorized`, `invalid_credentials`) */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not allowed: role, unverified email, step-up needed, or untrusted origin */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not found (also: another organisation's resource) */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Conflicts with the current state */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Invalid input, including password rules */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too many attempts; see Retry-After */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Error (see docs/specs/api-conventions.md) */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    update_registration_v1_admin_registration_put: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ModeChange"];
            };
        };
        responses: {
            /** @description Successful Response */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description Not signed in, or wrong credentials (`unauthorized`, `invalid_credentials`) */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not allowed: role, unverified email, step-up needed, or untrusted origin */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not found (also: another organisation's resource) */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Conflicts with the current state */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Invalid input, including password rules */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too many attempts; see Retry-After */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Error (see docs/specs/api-conventions.md) */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    invitations_v1_admin_beta_invitations_get: {
        parameters: {
            query?: {
                limit?: number;
                cursor?: string | null;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Page_BetaItem_"];
                };
            };
            /** @description Not signed in, or wrong credentials (`unauthorized`, `invalid_credentials`) */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not allowed: role, unverified email, step-up needed, or untrusted origin */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not found (also: another organisation's resource) */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Conflicts with the current state */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Invalid input, including password rules */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too many attempts; see Retry-After */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Error (see docs/specs/api-conventions.md) */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    invite_v1_admin_beta_invitations_post: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["Invite"];
            };
        };
        responses: {
            /** @description Successful Response */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description Not signed in, or wrong credentials (`unauthorized`, `invalid_credentials`) */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not allowed: role, unverified email, step-up needed, or untrusted origin */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not found (also: another organisation's resource) */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Conflicts with the current state */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Invalid input, including password rules */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too many attempts; see Retry-After */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Error (see docs/specs/api-conventions.md) */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    revoke_invite_v1_admin_beta_invitations__invitation_id__delete: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                invitation_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["Reason"];
            };
        };
        responses: {
            /** @description Successful Response */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description Not signed in, or wrong credentials (`unauthorized`, `invalid_credentials`) */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not allowed: role, unverified email, step-up needed, or untrusted origin */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not found (also: another organisation's resource) */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Conflicts with the current state */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Invalid input, including password rules */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too many attempts; see Retry-After */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Error (see docs/specs/api-conventions.md) */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    fleet_v1_admin_deployments_get: {
        parameters: {
            query?: {
                limit?: number;
                cursor?: string | null;
                target_cursor?: string | null;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Fleet"];
                };
            };
            /** @description Not signed in, or wrong credentials (`unauthorized`, `invalid_credentials`) */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not allowed: role, unverified email, step-up needed, or untrusted origin */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not found (also: another organisation's resource) */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Conflicts with the current state */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Invalid input, including password rules */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too many attempts; see Retry-After */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Error (see docs/specs/api-conventions.md) */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    log_v1_admin_audit_get: {
        parameters: {
            query?: {
                limit?: number;
                cursor?: string | null;
                event_type?: string | null;
                user_id?: string | null;
                organization_id?: string | null;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Page_AuditItem_"];
                };
            };
            /** @description Not signed in, or wrong credentials (`unauthorized`, `invalid_credentials`) */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not allowed: role, unverified email, step-up needed, or untrusted origin */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not found (also: another organisation's resource) */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Conflicts with the current state */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Invalid input, including password rules */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too many attempts; see Retry-After */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Error (see docs/specs/api-conventions.md) */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    user_delete_v1_admin_users__user_id__deletion_post: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                user_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["Reason"];
            };
        };
        responses: {
            /** @description Successful Response */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description Not signed in, or wrong credentials (`unauthorized`, `invalid_credentials`) */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not allowed: role, unverified email, step-up needed, or untrusted origin */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not found (also: another organisation's resource) */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Conflicts with the current state */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Invalid input, including password rules */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too many attempts; see Retry-After */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Error (see docs/specs/api-conventions.md) */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    set_active_organization_v1_me_active_organization_put: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ActiveOrganization"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Me"];
                };
            };
            /** @description Not signed in, or wrong credentials (`unauthorized`, `invalid_credentials`) */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not found (also: another organisation's resource) */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Invalid input, including password rules */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Error (see docs/specs/api-conventions.md) */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    create_organization_v1_organizations_post: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["OrganizationCreate"];
            };
        };
        responses: {
            /** @description Successful Response */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["OrganizationOut"];
                };
            };
            /** @description Not signed in, or wrong credentials (`unauthorized`, `invalid_credentials`) */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not allowed: role, unverified email, step-up needed, or untrusted origin */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Invalid input, including password rules */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Error (see docs/specs/api-conventions.md) */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    get_organization_v1_organizations__organization_id__get: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organization_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["OrganizationOut"];
                };
            };
            /** @description Not signed in, or wrong credentials (`unauthorized`, `invalid_credentials`) */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not found (also: another organisation's resource) */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Validation error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Error (see docs/specs/api-conventions.md) */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    rename_organization_v1_organizations__organization_id__patch: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organization_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["OrganizationUpdate"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["OrganizationOut"];
                };
            };
            /** @description Not signed in, or wrong credentials (`unauthorized`, `invalid_credentials`) */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not allowed: role, unverified email, step-up needed, or untrusted origin */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not found (also: another organisation's resource) */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Conflicts with the current state */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Invalid input, including password rules */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Error (see docs/specs/api-conventions.md) */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    list_members_v1_organizations__organization_id__members_get: {
        parameters: {
            query?: {
                limit?: number;
                cursor?: string | null;
            };
            header?: never;
            path: {
                organization_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["MemberPage"];
                };
            };
            /** @description Not signed in, or wrong credentials (`unauthorized`, `invalid_credentials`) */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not found (also: another organisation's resource) */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Invalid input, including password rules */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Error (see docs/specs/api-conventions.md) */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    remove_member_v1_organizations__organization_id__members__user_id__delete: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organization_id: string;
                user_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description Not signed in, or wrong credentials (`unauthorized`, `invalid_credentials`) */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not allowed: role, unverified email, step-up needed, or untrusted origin */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not found (also: another organisation's resource) */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Conflicts with the current state */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Validation error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Error (see docs/specs/api-conventions.md) */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    change_member_role_v1_organizations__organization_id__members__user_id__patch: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organization_id: string;
                user_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["RoleUpdate"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["MemberOut"];
                };
            };
            /** @description Not signed in, or wrong credentials (`unauthorized`, `invalid_credentials`) */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not allowed: role, unverified email, step-up needed, or untrusted origin */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not found (also: another organisation's resource) */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Conflicts with the current state */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Invalid input, including password rules */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Error (see docs/specs/api-conventions.md) */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    list_invitations_v1_organizations__organization_id__invitations_get: {
        parameters: {
            query?: {
                limit?: number;
                cursor?: string | null;
            };
            header?: never;
            path: {
                organization_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["InvitationPage"];
                };
            };
            /** @description Not signed in, or wrong credentials (`unauthorized`, `invalid_credentials`) */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not allowed: role, unverified email, step-up needed, or untrusted origin */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not found (also: another organisation's resource) */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Invalid input, including password rules */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Error (see docs/specs/api-conventions.md) */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    create_invitation_v1_organizations__organization_id__invitations_post: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organization_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["InvitationCreate"];
            };
        };
        responses: {
            /** @description Successful Response */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["InvitationOut"];
                };
            };
            /** @description Not signed in, or wrong credentials (`unauthorized`, `invalid_credentials`) */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not allowed: role, unverified email, step-up needed, or untrusted origin */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not found (also: another organisation's resource) */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Conflicts with the current state */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Invalid input, including password rules */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too many attempts; see Retry-After */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Error (see docs/specs/api-conventions.md) */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    revoke_invitation_v1_organizations__organization_id__invitations__invitation_id__delete: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organization_id: string;
                invitation_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description Not signed in, or wrong credentials (`unauthorized`, `invalid_credentials`) */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not allowed: role, unverified email, step-up needed, or untrusted origin */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not found (also: another organisation's resource) */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Validation error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Error (see docs/specs/api-conventions.md) */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    accept_invitation_v1_invitations_accept_post: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["InvitationAccept"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["OrganizationOut"];
                };
            };
            /** @description The link is invalid or has expired (`invalid_token`) */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not signed in, or wrong credentials (`unauthorized`, `invalid_credentials`) */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not allowed: role, unverified email, step-up needed, or untrusted origin */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Invalid input, including password rules */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too many attempts; see Retry-After */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Error (see docs/specs/api-conventions.md) */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    list_projects_v1_projects_get: {
        parameters: {
            query?: {
                status?: components["schemas"]["ProjectStatus"];
                q?: string | null;
                limit?: number;
                cursor?: string | null;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ProjectPage"];
                };
            };
            /** @description Not signed in, or wrong credentials (`unauthorized`, `invalid_credentials`) */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Invalid input, including password rules */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Error (see docs/specs/api-conventions.md) */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    create_project_v1_projects_post: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ProjectCreate"];
            };
        };
        responses: {
            /** @description Successful Response */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ProjectOut"];
                };
            };
            /** @description Not signed in, or wrong credentials (`unauthorized`, `invalid_credentials`) */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not allowed: role, unverified email, step-up needed, or untrusted origin */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Invalid input, including password rules */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Error (see docs/specs/api-conventions.md) */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    get_project_v1_projects__project_id__get: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                project_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ProjectOut"];
                };
            };
            /** @description Not signed in, or wrong credentials (`unauthorized`, `invalid_credentials`) */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not found (also: another organisation's resource) */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Validation error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Error (see docs/specs/api-conventions.md) */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    update_project_v1_projects__project_id__patch: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                project_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ProjectUpdate"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ProjectOut"];
                };
            };
            /** @description Not signed in, or wrong credentials (`unauthorized`, `invalid_credentials`) */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not allowed: role, unverified email, step-up needed, or untrusted origin */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not found (also: another organisation's resource) */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Conflicts with the current state */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Invalid input, including password rules */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Error (see docs/specs/api-conventions.md) */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    archive_project_v1_projects__project_id__archive_post: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                project_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ProjectOut"];
                };
            };
            /** @description Not signed in, or wrong credentials (`unauthorized`, `invalid_credentials`) */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not allowed: role, unverified email, step-up needed, or untrusted origin */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not found (also: another organisation's resource) */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Validation error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Error (see docs/specs/api-conventions.md) */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    restore_project_v1_projects__project_id__restore_post: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                project_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ProjectOut"];
                };
            };
            /** @description Not signed in, or wrong credentials (`unauthorized`, `invalid_credentials`) */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not allowed: role, unverified email, step-up needed, or untrusted origin */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not found (also: another organisation's resource) */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Validation error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Error (see docs/specs/api-conventions.md) */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    compile_source_v1_toolchain_compile_post: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["CompileRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["CompileResult"];
                };
            };
            /** @description No session */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Source over 64 KiB, or body over the API limit */
            413: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Validation error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too many compiles from this user; see Retry-After */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description The compiler sandbox could not be started */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description The compile did not finish within its time limit */
            504: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Error (see docs/specs/api-conventions.md) */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    toolchain_info_v1_toolchain_info_get: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ToolchainInfo"];
                };
            };
            /** @description No session */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Validation error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Error (see docs/specs/api-conventions.md) */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    validate_ladder_v1_ladder_validate_post: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["LadderValidateRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LadderValidation"];
                };
            };
            /** @description No session */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description The ladder is over 256 KiB or nested more than 40 levels */
            413: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not the shape of ladder.v1; `details` lists the problems */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too many ladder requests from this user; see Retry-After */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Error (see docs/specs/api-conventions.md) */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    compile_ladder_model_v1_ladder_compile_post: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["LadderCompileRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LadderCompilation"];
                };
            };
            /** @description No session */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description The ladder is over 256 KiB or nested more than 40 levels */
            413: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description The ladder has problems; `details` lists them */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too many ladder requests from this user; see Retry-After */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Error (see docs/specs/api-conventions.md) */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    list_plants_v1_plants_get: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PlantList"];
                };
            };
            /** @description Validation error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Error (see docs/specs/api-conventions.md) */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    get_plant_v1_plants__plant_id__get: {
        parameters: {
            query?: never;
            header?: {
                "if-none-match"?: string | null;
            };
            path: {
                plant_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PlantDetail"];
                };
            };
            /** @description Not modified (If-None-Match matched) */
            304: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description No such plant, scenario or reference trace */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Validation error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Error (see docs/specs/api-conventions.md) */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    get_reference_trace_v1_plants__plant_id__reference_trace_get: {
        parameters: {
            query: {
                /** @description A scenario id of the plant. */
                scenario: string;
            };
            header?: never;
            path: {
                plant_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Trace"];
                };
            };
            /** @description No such plant, scenario or reference trace */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Validation error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Error (see docs/specs/api-conventions.md) */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    list_programs_v1_projects__project_id__programs_get: {
        parameters: {
            query?: {
                limit?: number;
                cursor?: string | null;
            };
            header?: never;
            path: {
                project_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ProgramPage"];
                };
            };
            /** @description Not signed in, or wrong credentials (`unauthorized`, `invalid_credentials`) */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not found (also: another organisation's resource) */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Invalid input, including password rules */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Error (see docs/specs/api-conventions.md) */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    save_program_v1_projects__project_id__programs_post: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                project_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ProgramCreate"] | components["schemas"]["LadderProgramCreate"];
            };
        };
        responses: {
            /** @description Same program as the latest version */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ProgramVersionOut"];
                };
            };
            /** @description Successful Response */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ProgramVersionOut"];
                };
            };
            /** @description Not signed in, or wrong credentials (`unauthorized`, `invalid_credentials`) */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not allowed: role, unverified email, step-up needed, or untrusted origin */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not found (also: another organisation's resource) */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Conflicts with the current state */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Invalid input, including password rules */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Error (see docs/specs/api-conventions.md) */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    get_program_v1_programs__program_id__get: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                program_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ProgramVersionOut"];
                };
            };
            /** @description Not signed in, or wrong credentials (`unauthorized`, `invalid_credentials`) */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not found (also: another organisation's resource) */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Validation error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Error (see docs/specs/api-conventions.md) */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    get_program_ladder_v1_programs__program_id__ladder_get: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                program_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ProgramLadder"];
                };
            };
            /** @description Not signed in, or wrong credentials (`unauthorized`, `invalid_credentials`) */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not found (also: another organisation's resource) */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Validation error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Error (see docs/specs/api-conventions.md) */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    get_program_draft_v1_projects__project_id__program_draft_get: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                project_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ProgramDraftEnvelope"];
                };
            };
            /** @description Not signed in, or wrong credentials (`unauthorized`, `invalid_credentials`) */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not found (also: another organisation's resource) */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Validation error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Error (see docs/specs/api-conventions.md) */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    put_program_draft_v1_projects__project_id__program_draft_put: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                project_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ProgramDraftPut"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ProgramDraftOut"];
                };
            };
            /** @description Not signed in, or wrong credentials (`unauthorized`, `invalid_credentials`) */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not allowed: role, unverified email, step-up needed, or untrusted origin */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not found (also: another organisation's resource) */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Conflicts with the current state */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too large (`payload_too_large`) */
            413: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Invalid input, including password rules */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too many attempts; see Retry-After */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Error (see docs/specs/api-conventions.md) */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    delete_program_draft_v1_projects__project_id__program_draft_delete: {
        parameters: {
            query: {
                revision: number;
            };
            header?: never;
            path: {
                project_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description Not signed in, or wrong credentials (`unauthorized`, `invalid_credentials`) */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not allowed: role, unverified email, step-up needed, or untrusted origin */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not found (also: another organisation's resource) */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Conflicts with the current state */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Invalid input, including password rules */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too many attempts; see Retry-After */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Error (see docs/specs/api-conventions.md) */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    create_run_v1_runs_post: {
        parameters: {
            query?: never;
            header?: {
                "Idempotency-Key"?: string | null;
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["RunCreate"] | components["schemas"]["AgentRunCreate"];
            };
        };
        responses: {
            /** @description Successful Response */
            202: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["RunOut"];
                };
            };
            /** @description Not signed in, or wrong credentials (`unauthorized`, `invalid_credentials`) */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not allowed: role, unverified email, step-up needed, or untrusted origin */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not found (also: another organisation's resource) */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Conflicts with the current state */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Invalid input, including password rules */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too many attempts; see Retry-After */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Error (see docs/specs/api-conventions.md) */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    get_run_v1_runs__run_id__get: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                run_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["RunOut"];
                };
            };
            /** @description Not signed in, or wrong credentials (`unauthorized`, `invalid_credentials`) */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not found (also: another organisation's resource) */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Validation error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Error (see docs/specs/api-conventions.md) */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    list_runs_v1_projects__project_id__runs_get: {
        parameters: {
            query?: {
                program_id?: string | null;
                limit?: number;
                cursor?: string | null;
            };
            header?: never;
            path: {
                project_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["RunPage"];
                };
            };
            /** @description Not signed in, or wrong credentials (`unauthorized`, `invalid_credentials`) */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not found (also: another organisation's resource) */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Invalid input, including password rules */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Error (see docs/specs/api-conventions.md) */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    cancel_run_v1_runs__run_id__cancel_post: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                run_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            202: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["RunOut"];
                };
            };
            /** @description Not signed in, or wrong credentials (`unauthorized`, `invalid_credentials`) */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not allowed: role, unverified email, step-up needed, or untrusted origin */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not found (also: another organisation's resource) */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Conflicts with the current state */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Validation error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Error (see docs/specs/api-conventions.md) */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    get_report_v1_runs__run_id__report_get: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                run_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["RunReport"];
                };
            };
            /** @description Not signed in, or wrong credentials (`unauthorized`, `invalid_credentials`) */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not found (also: another organisation's resource) */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Conflicts with the current state */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Validation error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Error (see docs/specs/api-conventions.md) */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    get_trace_v1_runs__run_id__trace_get: {
        parameters: {
            query: {
                scenario: string;
            };
            header?: never;
            path: {
                run_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The scenario's stored `trace.v1` document */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Trace"];
                };
            };
            /** @description Not signed in, or wrong credentials (`unauthorized`, `invalid_credentials`) */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not found (also: another organisation's resource) */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Invalid input, including password rules */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Error (see docs/specs/api-conventions.md) */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    get_internal_values_v1_runs__run_id__internal_values_get: {
        parameters: {
            query: {
                scenario: string;
            };
            header?: never;
            path: {
                run_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The scenario's `internal-values.v1` record */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["InternalValues"];
                };
            };
            /** @description Not signed in, or wrong credentials (`unauthorized`, `invalid_credentials`) */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not found (also: another organisation's resource) */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Invalid input, including password rules */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Error (see docs/specs/api-conventions.md) */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    get_program_exports_v1_programs__program_id__exports_get: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                program_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ProgramExports"];
                };
            };
            /** @description Not signed in, or wrong credentials (`unauthorized`, `invalid_credentials`) */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not found (also: another organisation's resource) */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Validation error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too many attempts; see Retry-After */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Error (see docs/specs/api-conventions.md) */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    export_program_v1_programs__program_id__export_get: {
        parameters: {
            query: {
                format: components["schemas"]["ExportFormat"];
            };
            header?: never;
            path: {
                program_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The file, as an attachment. Its name is in `Content-Disposition`. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "text/plain": string;
                    "application/xml": string;
                };
            };
            /** @description Not signed in, or wrong credentials (`unauthorized`, `invalid_credentials`) */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not found (also: another organisation's resource) */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Conflicts with the current state */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Invalid input, including password rules */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too many attempts; see Retry-After */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Error (see docs/specs/api-conventions.md) */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    read_spec_v1_projects__project_id__spec_get: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                project_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["State"];
                };
            };
            /** @description Not signed in, or wrong credentials (`unauthorized`, `invalid_credentials`) */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not allowed: role, unverified email, step-up needed, or untrusted origin */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not found (also: another organisation's resource) */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Conflicts with the current state */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Invalid input, including password rules */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too many attempts; see Retry-After */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Error (see docs/specs/api-conventions.md) */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    edit_spec_v1_projects__project_id__spec_patch: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                project_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["Edit"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["State"];
                };
            };
            /** @description Not signed in, or wrong credentials (`unauthorized`, `invalid_credentials`) */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not allowed: role, unverified email, step-up needed, or untrusted origin */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not found (also: another organisation's resource) */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Conflicts with the current state */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Invalid input, including password rules */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too many attempts; see Retry-After */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Error (see docs/specs/api-conventions.md) */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    confirm_spec_v1_projects__project_id__spec_confirm_post: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                project_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["Revision"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Version"];
                };
            };
            /** @description Not signed in, or wrong credentials (`unauthorized`, `invalid_credentials`) */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not allowed: role, unverified email, step-up needed, or untrusted origin */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not found (also: another organisation's resource) */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Conflicts with the current state */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Invalid input, including password rules */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too many attempts; see Retry-After */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Error (see docs/specs/api-conventions.md) */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    read_bench_v1_projects__project_id__spec_versions__version_id__bench_get: {
        parameters: {
            query?: {
                plant_id?: string | null;
            };
            header?: never;
            path: {
                project_id: string;
                version_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PlantDetail"];
                };
            };
            /** @description Not signed in, or wrong credentials (`unauthorized`, `invalid_credentials`) */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not allowed: role, unverified email, step-up needed, or untrusted origin */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not found (also: another organisation's resource) */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Conflicts with the current state */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Invalid input, including password rules */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too many attempts; see Retry-After */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Error (see docs/specs/api-conventions.md) */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    send_message_v1_projects__project_id__spec_messages_post: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                project_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["Send"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "text/event-stream": string;
                };
            };
            /** @description Not signed in, or wrong credentials (`unauthorized`, `invalid_credentials`) */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not allowed: role, unverified email, step-up needed, or untrusted origin */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not found (also: another organisation's resource) */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Conflicts with the current state */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Invalid input, including password rules */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too many attempts; see Retry-After */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Error (see docs/specs/api-conventions.md) */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    rounds_v1_runs__run_id__rounds_get: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                run_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Attempt"][];
                };
            };
            /** @description Not signed in, or wrong credentials (`unauthorized`, `invalid_credentials`) */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not allowed: role, unverified email, step-up needed, or untrusted origin */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not found (also: another organisation's resource) */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Conflicts with the current state */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Invalid input, including password rules */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too many attempts; see Retry-After */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Error (see docs/specs/api-conventions.md) */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    explanation_v1_runs__run_id__explanation_get: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                run_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        [key: string]: string | null;
                    };
                };
            };
            /** @description Not signed in, or wrong credentials (`unauthorized`, `invalid_credentials`) */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not allowed: role, unverified email, step-up needed, or untrusted origin */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not found (also: another organisation's resource) */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Conflicts with the current state */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Invalid input, including password rules */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too many attempts; see Retry-After */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Error (see docs/specs/api-conventions.md) */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    agent_log_v1_runs__run_id__agent_log_get: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                run_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        [key: string]: {
                            [key: string]: unknown;
                        }[];
                    };
                };
            };
            /** @description Not signed in, or wrong credentials (`unauthorized`, `invalid_credentials`) */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not allowed: role, unverified email, step-up needed, or untrusted origin */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not found (also: another organisation's resource) */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Conflicts with the current state */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Invalid input, including password rules */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too many attempts; see Retry-After */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Error (see docs/specs/api-conventions.md) */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    plant_components_v1_plant_components_get: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        [key: string]: unknown;
                    };
                };
            };
            /** @description Not signed in, or wrong credentials (`unauthorized`, `invalid_credentials`) */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not allowed: role, unverified email, step-up needed, or untrusted origin */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not found (also: another organisation's resource) */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Conflicts with the current state */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Invalid input, including password rules */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too many attempts; see Retry-After */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Error (see docs/specs/api-conventions.md) */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    read_plant_v1_projects__project_id__plant_get: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                project_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PlantState"];
                };
            };
            /** @description Not signed in, or wrong credentials (`unauthorized`, `invalid_credentials`) */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not allowed: role, unverified email, step-up needed, or untrusted origin */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not found (also: another organisation's resource) */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Conflicts with the current state */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Invalid input, including password rules */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too many attempts; see Retry-After */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Error (see docs/specs/api-conventions.md) */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    edit_plant_v1_projects__project_id__plant_patch: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                project_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ChangePlant"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PlantState"];
                };
            };
            /** @description Not signed in, or wrong credentials (`unauthorized`, `invalid_credentials`) */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not allowed: role, unverified email, step-up needed, or untrusted origin */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not found (also: another organisation's resource) */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Conflicts with the current state */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Invalid input, including password rules */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too many attempts; see Retry-After */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Error (see docs/specs/api-conventions.md) */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    request_proposal_v1_projects__project_id__plant_propose_post: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                project_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["Propose"];
            };
        };
        responses: {
            /** @description Successful Response */
            202: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PlantState"];
                };
            };
            /** @description Not signed in, or wrong credentials (`unauthorized`, `invalid_credentials`) */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not allowed: role, unverified email, step-up needed, or untrusted origin */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not found (also: another organisation's resource) */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Conflicts with the current state */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Invalid input, including password rules */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too many attempts; see Retry-After */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Error (see docs/specs/api-conventions.md) */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    confirm_plant_v1_projects__project_id__plant_confirm_post: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                project_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["Revision"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PlantState"];
                };
            };
            /** @description Not signed in, or wrong credentials (`unauthorized`, `invalid_credentials`) */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not allowed: role, unverified email, step-up needed, or untrusted origin */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not found (also: another organisation's resource) */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Conflicts with the current state */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Invalid input, including password rules */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too many attempts; see Retry-After */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Error (see docs/specs/api-conventions.md) */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    list_benchmark_summaries_v1_benchmark_summaries_get: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["SummaryList"];
                };
            };
            /** @description Not signed in, or wrong credentials (`unauthorized`, `invalid_credentials`) */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Validation error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Error (see docs/specs/api-conventions.md) */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    get_benchmark_summary_v1_benchmark_summaries__summary_id__get: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                summary_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["SummaryDetail"];
                };
            };
            /** @description Not signed in, or wrong credentials (`unauthorized`, `invalid_credentials`) */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not found (also: another organisation's resource) */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Validation error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Error (see docs/specs/api-conventions.md) */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    compare_benchmark_summaries_v1_benchmark_comparisons_get: {
        parameters: {
            query: {
                left: string;
                right: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ConfigurationComparison"];
                };
            };
            /** @description Not signed in, or wrong credentials (`unauthorized`, `invalid_credentials`) */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not found (also: another organisation's resource) */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Conflicts with the current state */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Validation error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Error (see docs/specs/api-conventions.md) */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    get_usage_v1_me_usage_get: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["UsageOut"];
                };
            };
            /** @description Not signed in, or wrong credentials (`unauthorized`, `invalid_credentials`) */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Validation error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Error (see docs/specs/api-conventions.md) */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    get_site_v1_site_get: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["SiteOut"];
                };
            };
            /** @description Not signed in, or wrong credentials (`unauthorized`, `invalid_credentials`) */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Validation error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Error (see docs/specs/api-conventions.md) */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    list_targets_v1_targets_get: {
        parameters: {
            query?: {
                limit?: number;
                cursor?: string | null;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["TargetPage"];
                };
            };
            /** @description Not signed in, or wrong credentials (`unauthorized`, `invalid_credentials`) */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Invalid input, including password rules */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Error (see docs/specs/api-conventions.md) */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    register_target_v1_targets_post: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["TargetIn"];
            };
        };
        responses: {
            /** @description Successful Response */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["TargetOut"];
                };
            };
            /** @description Not signed in, or wrong credentials (`unauthorized`, `invalid_credentials`) */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not allowed: role, unverified email, step-up needed, or untrusted origin */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Conflicts with the current state */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Invalid input, including password rules */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Error (see docs/specs/api-conventions.md) */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    get_target_v1_targets__target_id__get: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                target_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["TargetOut"];
                };
            };
            /** @description Not signed in, or wrong credentials (`unauthorized`, `invalid_credentials`) */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not found (also: another organisation's resource) */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Validation error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Error (see docs/specs/api-conventions.md) */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    change_target_v1_targets__target_id__versions_post: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                target_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["TargetIn"];
            };
        };
        responses: {
            /** @description Nothing changed. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["TargetOut"];
                };
            };
            /** @description Successful Response */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["TargetOut"];
                };
            };
            /** @description Not signed in, or wrong credentials (`unauthorized`, `invalid_credentials`) */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not allowed: role, unverified email, step-up needed, or untrusted origin */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not found (also: another organisation's resource) */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Conflicts with the current state */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Invalid input, including password rules */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Error (see docs/specs/api-conventions.md) */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    get_target_status_v1_targets__target_id__status_get: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                target_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["TargetStatusOut"];
                };
            };
            /** @description Not signed in, or wrong credentials (`unauthorized`, `invalid_credentials`) */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not found (also: another organisation's resource) */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Validation error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Error (see docs/specs/api-conventions.md) */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    list_deployments_v1_deployments_get: {
        parameters: {
            query?: {
                project_id?: string | null;
                target_id?: string | null;
                limit?: number;
                cursor?: string | null;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["DeploymentPage"];
                };
            };
            /** @description Not signed in, or wrong credentials (`unauthorized`, `invalid_credentials`) */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Invalid input, including password rules */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Error (see docs/specs/api-conventions.md) */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    request_deployment_v1_deployments_post: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["DeploymentCreate"];
            };
        };
        responses: {
            /** @description Successful Response */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["DeploymentOut"];
                };
            };
            /** @description Not signed in, or wrong credentials (`unauthorized`, `invalid_credentials`) */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not allowed: role, unverified email, step-up needed, or untrusted origin */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not found (also: another organisation's resource) */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Conflicts with the current state */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Invalid input, including password rules */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Error (see docs/specs/api-conventions.md) */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    get_deployment_v1_deployments__deployment_id__get: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                deployment_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["DeploymentDetail"];
                };
            };
            /** @description Not signed in, or wrong credentials (`unauthorized`, `invalid_credentials`) */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not found (also: another organisation's resource) */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Validation error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Error (see docs/specs/api-conventions.md) */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    review_deployment_v1_deployments__deployment_id__approval_token_post: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                deployment_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApprovalReview"];
                };
            };
            /** @description Not signed in, or wrong credentials (`unauthorized`, `invalid_credentials`) */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not allowed: role, unverified email, step-up needed, or untrusted origin */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not found (also: another organisation's resource) */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Conflicts with the current state */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Validation error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Error (see docs/specs/api-conventions.md) */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    approve_deployment_v1_deployments__deployment_id__approve_post: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                deployment_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ApproveIn"];
            };
        };
        responses: {
            /** @description Successful Response */
            202: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["DeploymentOut"];
                };
            };
            /** @description Not signed in, or wrong credentials (`unauthorized`, `invalid_credentials`) */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not allowed: role, unverified email, step-up needed, or untrusted origin */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not found (also: another organisation's resource) */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Conflicts with the current state */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Invalid input, including password rules */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Error (see docs/specs/api-conventions.md) */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    stop_deployment_v1_deployments__deployment_id__stop_post: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                deployment_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            202: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["DeploymentOut"];
                };
            };
            /** @description Not signed in, or wrong credentials (`unauthorized`, `invalid_credentials`) */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not allowed: role, unverified email, step-up needed, or untrusted origin */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not found (also: another organisation's resource) */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Conflicts with the current state */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Validation error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Error (see docs/specs/api-conventions.md) */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    list_audit_events_v1_audit_get: {
        parameters: {
            query: {
                entity: components["schemas"]["AuditedEntity"];
                deployment_id?: string | null;
                limit?: number;
                cursor?: string | null;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AuditPage"];
                };
            };
            /** @description Not signed in, or wrong credentials (`unauthorized`, `invalid_credentials`) */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Invalid input, including password rules */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Error (see docs/specs/api-conventions.md) */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
}
