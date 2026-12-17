-dontwarn org.slf4j.**
-dontwarn com.google.mlkit.**
-dontwarn com.google.android.gms.**
-keep class com.kendoxion.kx3ag.system.shell.ShellUserService { <init>(); }
-keep class org.scilab.forge.jlatexmath.** { *; }
-keep class ru.noties.jlatexmath.** { *; }
-keep class com.kendoxion.kx3ag.tools.phone.PhoneScriptBridge { public *; }

# Keep kotlinx.serialization serializers and companions under R8 full mode
-keepattributes *Annotation*, InnerClasses, Signature, EnclosingMethod
-keepclassmembers class * {
    @kotlinx.serialization.Serializable <fields>;
}
-keep,includedescriptorclasses class com.kendoxion.kx3ag.**$$serializer { *; }
-keepclassmembers class com.kendoxion.kx3ag.** {
    *** Companion;
}
-keepclasseswithmembers class com.kendoxion.kx3ag.** {
    kotlinx.serialization.KSerializer serializer(...);
}
-keepclassmembers enum com.kendoxion.kx3ag.** {
    public static **[] values();
    public static ** valueOf(java.lang.String);
}

# Keep MaterialKolor dynamic scheme builders under R8 full mode
-keep class com.materialkolor.DynamicColorSchemeKt { *; }

# Keep JNI bridge & native stream callback for embedded llama.cpp (libkx3_local.so) and PTY (libkx3_pty.so)
-keep class com.kendoxion.kx3ag.local.LocalLlamaNative { *; }
-keep interface com.kendoxion.kx3ag.local.LocalStreamCallback { *; }
-keep class * implements com.kendoxion.kx3ag.local.LocalStreamCallback {
    public boolean onEvent(byte[]);
}
-keep class com.kendoxion.kx3ag.terminal.Kx3Pty { *; }
-dontwarn com.jcraft.jsch.**
-dontwarn com.jcraft.jzlib.**
-dontwarn org.bouncycastle.**
-dontwarn org.ietf.jgss.**
-dontwarn javax.naming.**
-keep class com.jcraft.jsch.** { *; }
-dontwarn org.apache.commons.compress.**
-dontwarn org.tukaani.xz.**
-dontwarn com.github.luben.zstd.**
-dontwarn org.brotli.dec.**
-dontwarn org.objectweb.asm.**
