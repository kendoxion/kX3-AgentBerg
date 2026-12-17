#include <jni.h>
#include <dirent.h>
#include <errno.h>
#include <fcntl.h>
#include <signal.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/ioctl.h>
#include <sys/syscall.h>
#include <sys/wait.h>
#include <termios.h>
#include <unistd.h>

namespace {

void throwIo(JNIEnv *env, const char *what) {
    char message[256];
    snprintf(message, sizeof(message), "%s: %s", what, strerror(errno));
    jclass cls = env->FindClass("java/io/IOException");
    if (cls != nullptr) env->ThrowNew(cls, message);
}

char *copyString(JNIEnv *env, jstring value) {
    const char *utf = env->GetStringUTFChars(value, nullptr);
    char *copy = strdup(utf ? utf : "");
    if (utf) env->ReleaseStringUTFChars(value, utf);
    return copy;
}

char **toArgv(JNIEnv *env, jobjectArray array) {
    const jsize n = array == nullptr ? 0 : env->GetArrayLength(array);
    auto out = static_cast<char **>(calloc(static_cast<size_t>(n) + 1, sizeof(char *)));
    jsize used = 0;
    for (jsize i = 0; i < n; i++) {
        auto item = static_cast<jstring>(env->GetObjectArrayElement(array, i));
        if (item == nullptr) continue;
        out[used++] = copyString(env, item);
        env->DeleteLocalRef(item);
    }
    return out;
}

void freeArgv(char **argv) {
    if (!argv) return;
    for (char **p = argv; *p != nullptr; p++) free(*p);
    free(argv);
}

void closeInheritedFds() {
#ifdef __NR_close_range
    if (syscall(__NR_close_range, 3, ~0U, 0) == 0) return;
#endif
    DIR *dir = opendir("/proc/self/fd");
    if (dir == nullptr) {
        long max = sysconf(_SC_OPEN_MAX);
        if (max < 0 || max > 4096) max = 1024;
        for (int fd = 3; fd < max; fd++) close(fd);
        return;
    }
    const int self = dirfd(dir);
    struct dirent *entry;
    while ((entry = readdir(dir)) != nullptr) {
        const int fd = atoi(entry->d_name);
        if (fd > 2 && fd != self) close(fd);
    }
    closedir(dir);
}

} // namespace

extern "C" JNIEXPORT jint JNICALL
Java_com_kendoxion_kx3ag_terminal_Kx3Pty_nativeStart(
    JNIEnv *env,
    jclass,
    jstring jpath,
    jobjectArray jargv,
    jobjectArray jenvp,
    jstring jcwd,
    jint rows,
    jint cols,
    jintArray jpid) {
    char *path = copyString(env, jpath);
    char *cwd = copyString(env, jcwd);
    char **argv = toArgv(env, jargv);
    char **envp = toArgv(env, jenvp);
    auto release = [&]() {
        free(path);
        free(cwd);
        freeArgv(argv);
        freeArgv(envp);
    };

    const int master = open("/dev/ptmx", O_RDWR | O_CLOEXEC);
    if (master < 0) {
        throwIo(env, "open /dev/ptmx");
        release();
        return -1;
    }
    char slaveName[64];
    if (grantpt(master) != 0 || unlockpt(master) != 0 ||
        ptsname_r(master, slaveName, sizeof(slaveName)) != 0) {
        throwIo(env, "pty setup");
        close(master);
        release();
        return -1;
    }

    struct termios tios{};
    if (tcgetattr(master, &tios) == 0) {
        tios.c_iflag |= IUTF8;
        tios.c_iflag &= ~(IXON | IXOFF);
        tcsetattr(master, TCSANOW, &tios);
    }

    struct winsize size{};
    size.ws_row = static_cast<unsigned short>(rows > 0 ? rows : 24);
    size.ws_col = static_cast<unsigned short>(cols > 0 ? cols : 80);
    ioctl(master, TIOCSWINSZ, &size);

    const pid_t pid = fork();
    if (pid < 0) {
        throwIo(env, "fork");
        close(master);
        release();
        return -1;
    }
    if (pid == 0) {
        sigset_t all;
        sigfillset(&all);
        sigprocmask(SIG_UNBLOCK, &all, nullptr);
        for (int sig = 1; sig < NSIG; sig++) signal(sig, SIG_DFL);
        close(master);
        setsid();
        const int slave = open(slaveName, O_RDWR);
        if (slave < 0) _exit(126);
        ioctl(slave, TIOCSCTTY, 0);
        dup2(slave, 0);
        dup2(slave, 1);
        dup2(slave, 2);
        if (slave > 2) close(slave);
        closeInheritedFds();
        if (chdir(cwd) != 0) chdir("/");
        execve(path, argv, envp);
        const char *msg = "kx3_pty: failed to exec shell\r\n";
        (void)write(2, msg, strlen(msg));
        _exit(127);
    }

    release();
    const jint pidValue = static_cast<jint>(pid);
    env->SetIntArrayRegion(jpid, 0, 1, &pidValue);
    return master;
}

extern "C" JNIEXPORT void JNICALL
Java_com_kendoxion_kx3ag_terminal_Kx3Pty_nativeResize(
    JNIEnv *, jclass, jint fd, jint rows, jint cols) {
    struct winsize size{};
    size.ws_row = static_cast<unsigned short>(rows > 0 ? rows : 24);
    size.ws_col = static_cast<unsigned short>(cols > 0 ? cols : 80);
    ioctl(fd, TIOCSWINSZ, &size);
}

extern "C" JNIEXPORT jint JNICALL
Java_com_kendoxion_kx3ag_terminal_Kx3Pty_nativeWaitFor(JNIEnv *, jclass, jint pid) {
    int status = 0;
    while (waitpid(pid, &status, 0) < 0) {
        if (errno != EINTR) return -1;
    }
    if (WIFEXITED(status)) return WEXITSTATUS(status);
    if (WIFSIGNALED(status)) return 128 + WTERMSIG(status);
    return -1;
}

extern "C" JNIEXPORT void JNICALL
Java_com_kendoxion_kx3ag_terminal_Kx3Pty_nativeKill(JNIEnv *, jclass, jint pid, jint sig) {
    if (pid > 0) {
        kill(-pid, sig);
        kill(pid, sig);
    }
}
