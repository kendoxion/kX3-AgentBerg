-dontwarn org.slf4j.**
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
