# SMBJ also references optional desktop Kerberos APIs, which Android does not ship.
# Network storage uses its NTLM password authenticator and direct Bouncy Castle primitives.
-dontwarn javax.naming.**
-dontwarn javax.security.auth.kerberos.**
-dontwarn org.ietf.jgss.**

# SMBJ's MBassador callbacks are discovered through reflection. They use plain @Handler
# methods without expression conditions, so MBassador's optional Java EL is unused.
-keepattributes RuntimeVisibleAnnotations,AnnotationDefault
-keepclassmembers class com.hierynomus.smbj.** {
    @net.engio.mbassy.listener.Handler <methods>;
}
-dontwarn javax.el.**
