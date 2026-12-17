cmake_minimum_required(VERSION 3.22.1)
project(kx3_local LANGUAGES C CXX)

set(CMAKE_CXX_STANDARD 17)
set(CMAKE_BUILD_TYPE Release CACHE STRING "Native LLM inference requires Release optimization" FORCE)
set(CMAKE_POSITION_INDEPENDENT_CODE ON)

include(FetchContent)

set(BUILD_SHARED_LIBS ON CACHE BOOL "" FORCE)
set(LLAMA_BUILD_TESTS OFF CACHE BOOL "" FORCE)
set(LLAMA_BUILD_EXAMPLES OFF CACHE BOOL "" FORCE)
set(LLAMA_BUILD_TOOLS OFF CACHE BOOL "" FORCE)
set(LLAMA_BUILD_SERVER OFF CACHE BOOL "" FORCE)
set(LLAMA_BUILD_COMMON ON CACHE BOOL "" FORCE)
set(LLAMA_BUILD_MTMD OFF CACHE BOOL "" FORCE)
set(LLAMA_CURL OFF CACHE BOOL "" FORCE)
set(GGML_NATIVE OFF CACHE BOOL "" FORCE)
set(GGML_OPENMP OFF CACHE BOOL "" FORCE)
set(GGML_LLAMAFILE OFF CACHE BOOL "" FORCE)
set(GGML_BACKEND_DL ON CACHE BOOL "" FORCE)
set(GGML_CPU_ALL_VARIANTS OFF CACHE BOOL "" FORCE)
set(GGML_AVX OFF CACHE BOOL "" FORCE)
set(GGML_AVX2 OFF CACHE BOOL "" FORCE)
set(GGML_FMA OFF CACHE BOOL "" FORCE)
set(GGML_F16C OFF CACHE BOOL "" FORCE)

# ARM64 KleidiAI fast quantized CPU kernels (Option A)
if(ANDROID AND ANDROID_ABI STREQUAL "arm64-v8a")
    set(GGML_CPU_KLEIDIAI ON CACHE BOOL "" FORCE)
else()
    set(GGML_CPU_KLEIDIAI OFF CACHE BOOL "" FORCE)
endif()

# Vulkan GPU acceleration bundled directly into APK (Option B)
if(ANDROID AND (ANDROID_ABI STREQUAL "arm64-v8a" OR ANDROID_ABI STREQUAL "x86_64"))
    FetchContent_Declare(vulkan_headers
        URL https://codeload.github.com/KhronosGroup/Vulkan-Headers/tar.gz/v1.4.363
        URL_HASH SHA256=cbaf687d3c59b9666fe080e7f8396b6b4f4d344a768ee6b337c59852f4526b68)
    FetchContent_Declare(spirv_headers
        URL https://codeload.github.com/KhronosGroup/SPIRV-Headers/tar.gz/vulkan-sdk-1.4.341.0
        URL_HASH SHA256=cab0a654c4917e16367483296b44cdb1d614e3120c721beafcd37e3a8580486c)
    FetchContent_MakeAvailable(vulkan_headers spirv_headers)

    set(Vulkan_INCLUDE_DIR "${vulkan_headers_SOURCE_DIR}/include" CACHE PATH "" FORCE)
    find_library(ANDROID_VULKAN_LIBRARY vulkan REQUIRED)
    set(Vulkan_LIBRARY "${ANDROID_VULKAN_LIBRARY}" CACHE FILEPATH "" FORCE)
    find_program(HOST_GLSLC glslc NO_CMAKE_FIND_ROOT_PATH REQUIRED)
    set(Vulkan_GLSLC_EXECUTABLE "${HOST_GLSLC}" CACHE FILEPATH "" FORCE)

    file(MAKE_DIRECTORY "${CMAKE_BINARY_DIR}/spirv-config")
    file(WRITE "${CMAKE_BINARY_DIR}/spirv-config/SPIRV-HeadersConfig.cmake" "set(SPIRV-Headers_FOUND TRUE)\n")
    set(SPIRV-Headers_DIR "${CMAKE_BINARY_DIR}/spirv-config")
    include_directories("${spirv_headers_SOURCE_DIR}/include")
    set(GGML_VULKAN ON CACHE BOOL "" FORCE)
endif()

set(LLAMA_REVISION 19cce6919992fdffd92e0ac152caaf1e2b8f254e)
FetchContent_Declare(llama
    BINARY_DIR "${CMAKE_BINARY_DIR}/llama-${LLAMA_REVISION}"
    URL https://codeload.github.com/ggml-org/llama.cpp/tar.gz/19cce6919992fdffd92e0ac152caaf1e2b8f254e
    URL_HASH SHA256=e16c6d1076af7a2bdb351e22176dd4b302f244ac4c3822604e2ec64a8a783d44
)
FetchContent_MakeAvailable(llama)

if(TARGET ggml-vulkan)
    target_link_options(ggml-vulkan PRIVATE "-Wl,-soname,libggml-vulkan.so" "-Wl,-z,max-page-size=16384")
    # Resolve Vulkan 1.1 calls via dispatcher for clean loading across Android 10-16.
    set(vulkan_source "${llama_SOURCE_DIR}/ggml/src/ggml-vulkan/ggml-vulkan.cpp")
    file(READ "${vulkan_source}" vulkan_original)
    string(REPLACE "    vkGetPhysicalDeviceFeatures2(" "    VULKAN_HPP_DEFAULT_DISPATCHER.vkGetPhysicalDeviceFeatures2(" vulkan_patched "${vulkan_original}")
    if(NOT vulkan_original STREQUAL vulkan_patched)
        file(WRITE "${vulkan_source}" "${vulkan_patched}")
    endif()
endif()

if(TARGET ggml-cpu)
    target_link_options(ggml-cpu PRIVATE "-Wl,-z,max-page-size=16384")
endif()

if(TARGET ggml-base)
    target_link_options(ggml-base PRIVATE "-Wl,-z,max-page-size=16384")
endif()

if(TARGET ggml)
    target_link_options(ggml PRIVATE "-Wl,-z,max-page-size=16384")
endif()

if(TARGET llama)
    target_link_options(llama PRIVATE "-Wl,-z,max-page-size=16384")
endif()

add_library(kx3_pty SHARED kx3_pty.cpp)
target_link_options(kx3_pty PRIVATE "-Wl,-z,max-page-size=16384")

add_library(kx3_local SHARED kx3_local_jni.cpp)
target_link_libraries(kx3_local PRIVATE llama llama-common)
add_dependencies(kx3_local kx3_pty)

if(TARGET ggml-cpu)
    add_dependencies(kx3_local ggml-cpu)
endif()
if(TARGET ggml-vulkan)
    add_dependencies(kx3_local ggml-vulkan)
endif()

if(ANDROID)
    target_link_libraries(kx3_local PRIVATE android log)
else()
    find_package(JNI REQUIRED)
    target_include_directories(kx3_local PRIVATE ${JNI_INCLUDE_DIRS})
endif()

target_link_options(kx3_local PRIVATE "-Wl,-z,max-page-size=16384")
