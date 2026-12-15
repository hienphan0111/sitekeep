/** Enterprise single sign-on (docs/features/SSO.md): SAML providers and e-mail domain rules (Administration → Sign-in Security). */
import type { SamlIdpMetadataDto, SamlProviderDto, SamlProviderInput, SsoDomainDto, SsoRouteDto } from "@sitekeep/shared";
import { del, get, post, put } from "./client";

export interface SsoProviderOption {
  ref: string;
  name: string;
  enabled: boolean;
  allowedDomains: string[];
}

export const ssoApi = {
  samlList: () => get<SamlProviderDto[]>("/admin/saml-providers"),
  samlCreate: (p: SamlProviderInput) => post<SamlProviderDto[]>("/admin/saml-providers", p),
  samlUpdate: (id: string, p: SamlProviderInput) => put<SamlProviderDto[]>(`/admin/saml-providers/${encodeURIComponent(id)}`, p),
  samlRemove: (id: string) => del<SamlProviderDto[]>(`/admin/saml-providers/${encodeURIComponent(id)}`),
  parseMetadata: (xml: string) => post<SamlIdpMetadataDto>("/admin/saml-providers/parse-metadata", { xml }),
  domains: () => get<SsoDomainDto[]>("/admin/sso-domains"),
  saveDomains: (list: SsoDomainDto[]) => put<SsoDomainDto[]>("/admin/sso-domains", list),
  providers: () => get<SsoProviderOption[]>("/admin/sso-providers"),
  /** Public: where the sign-in page should send this address. */
  route: (email: string) => get<SsoRouteDto>(`/auth/sso/route?email=${encodeURIComponent(email)}`),
};
