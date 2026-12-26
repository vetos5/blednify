# SMBJ also references optional desktop Kerberos APIs, which Android does not ship.
# Network storage uses its NTLM password authenticator and direct Bouncy Castle primitives.
-dontwarn javax.naming.**
-dontwarn javax.security.auth.kerberos.**
-dontwarn org.ietf.jgss.**
