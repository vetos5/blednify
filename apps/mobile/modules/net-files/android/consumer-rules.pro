# SMBJ also references optional desktop Kerberos APIs, which Android does not ship.
# Network storage uses its NTLM password authenticator and direct Bouncy Castle primitives.
-dontwarn javax.naming.**
-dontwarn javax.security.auth.kerberos.**
-dontwarn org.ietf.jgss.**

# SMBJ's MBassador callbacks are discovered through reflection, and MBassador also creates its
# handler invocations by reflected constructor: without them every SMB connection fails in a
# release build. Callbacks are plain @Handler methods, so the optional Java EL is unused.
-keep class net.engio.mbassy.** { *; }
-keepattributes RuntimeVisibleAnnotations,AnnotationDefault
-keepclassmembers class com.hierynomus.smbj.** {
    @net.engio.mbassy.listener.Handler <methods>;
}
-dontwarn javax.el.**
